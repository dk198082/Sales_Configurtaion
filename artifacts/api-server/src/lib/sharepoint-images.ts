import type { Response as ExpressResponse } from "express";
import { getCatalog } from "./catalog-store";
import { ImageCache, versionTag, type CachedImage, type ImageSize } from "./image-cache";
import { createPictureStore } from "./picture-store";
import { RENDITIONS, RENDITION_SIZES, renderRenditions, loadSharp, type RenditionSize } from "./picture-renditions";

export type SerializedSharePointImage = {
  id: string;
  itemNumber: string;
  fileName: string;
  contentType: string;
  sortOrder: number;
  url: string;
  source: "sharepoint";
};

type DriveFile = {
  id: string;
  name: string;
  mimeType: string;
  /** Changes whenever the file's content changes (from SharePoint's cTag/eTag). */
  version: string;
};

type CachedIndex = {
  builtAt: number;
  driveId: string;
  byItemLower: Map<string, SerializedSharePointImage[]>;
  byDriveItemId: Map<string, DriveFile>;
};

const INDEX_TTL_MS = 10 * 60 * 1000;
const IMAGE_EXTENSIONS: Record<string, string> = {
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".gif": "image/gif",
};

let tokenCache: { token: string; expiresAt: number } | null = null;
let driveIdCache: string | null = null;
let indexCache: CachedIndex | null = null;
let inflightIndex: Promise<CachedIndex | null> | null = null;

/** Recently shown pictures, in memory (thumb ~40 KB, view ~300 KB). Small on purpose. */
const imageCache = new ImageCache(Math.max(8, Number(process.env.PICTURE_MEMORY_CACHE_MB) || 64) * 1024 * 1024);
/** The app's own stored copies of every picture (Azure Blob Storage), made once from SharePoint. */
const store = createPictureStore();

/**
 * SharePoint is read with the app's own Entra App Registration (application permission). Accepts the same
 * setting names as sign-in (lib/auth.ts), so one set of values works for both.
 */
function graphCredentials() {
  const pick = (...names: string[]) => names.map((n) => process.env[n]?.trim()).find(Boolean) ?? "";
  return {
    tenantId: pick("AZURE_TENANT_ID", "ENTRA_TENANT_ID", "TENANT_ID"),
    clientId: pick("ENTRA_CLIENT_ID", "CLIENT_ID"),
    clientSecret: pick("ENTRA_CLIENT_SECRET", "CLIENT_SECRET"),
  };
}

function isConfigured(): boolean {
  const { tenantId, clientId, clientSecret } = graphCredentials();
  return Boolean(
    tenantId &&
      clientId &&
      clientSecret &&
      process.env.SHAREPOINT_HOSTNAME?.trim() &&
      process.env.SHAREPOINT_SITE_PATH?.trim(),
  );
}

function getFolderPath(): string {
  const raw = process.env.SHAREPOINT_IMAGES_FOLDER?.trim() || "CRM Quote Products";
  // Strip optional leading "/" or "Documents/" / "Shared Documents/" since we query the Documents drive root
  return raw
    .replace(/^\/+/, "")
    .replace(/^(?:Shared\s+)?Documents\//i, "")
    .replace(/\/+$/, "");
}

async function getAccessToken(): Promise<string> {
  if (tokenCache && Date.now() < tokenCache.expiresAt - 5 * 60 * 1000) {
    return tokenCache.token;
  }
  const { tenantId, clientId, clientSecret } = graphCredentials();

  const res = await fetch(`https://login.microsoftonline.com/${tenantId}/oauth2/v2.0/token`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      scope: "https://graph.microsoft.com/.default",
      grant_type: "client_credentials",
    }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!res.ok) {
    throw new Error(`Graph token request failed (${res.status})`);
  }
  const data = (await res.json()) as { access_token: string; expires_in?: number };
  tokenCache = {
    token: data.access_token,
    expiresAt: Date.now() + (data.expires_in ?? 3600) * 1000,
  };
  return tokenCache.token;
}

async function getDocumentsDriveId(token: string): Promise<string> {
  if (driveIdCache) return driveIdCache;
  const hostname = process.env.SHAREPOINT_HOSTNAME!.trim();
  const rawPath = process.env.SHAREPOINT_SITE_PATH!.trim();
  const cleanPath = rawPath.startsWith("/") ? rawPath : `/${rawPath}`;
  const headers = { Authorization: `Bearer ${token}` };

  const siteRes = await graphRequest(`https://graph.microsoft.com/v1.0/sites/${hostname}:${cleanPath}`, { headers });
  if (!siteRes.ok) {
    throw new Error(`SharePoint site lookup failed (${siteRes.status})`);
  }
  const site = (await siteRes.json()) as { id: string };

  const drivesRes = await graphRequest(`https://graph.microsoft.com/v1.0/sites/${site.id}/drives`, { headers });
  if (!drivesRes.ok) {
    throw new Error(`SharePoint drives lookup failed (${drivesRes.status})`);
  }
  const drives = (await drivesRes.json()) as { value?: { id: string; name: string }[] };
  const docs = (drives.value ?? []).find((d) => /^documents$/i.test(d.name)) ?? drives.value?.[0];
  if (!docs) {
    throw new Error("No document library found on SharePoint site.");
  }
  driveIdCache = docs.id;
  return docs.id;
}

function parseImageFileName(
  fileName: string,
  knownItemsLower: Map<string, string>,
): { itemNumber: string; sortOrder: number; contentType: string } | null {
  const dot = fileName.lastIndexOf(".");
  if (dot <= 0) return null;
  const ext = fileName.slice(dot).toLowerCase();
  const contentType = IMAGE_EXTENSIONS[ext];
  if (!contentType) return null;

  const stem = fileName.slice(0, dot).trim();
  if (!stem) return null;

  // 1. Exact match against known catalog item numbers (preserves P/Ns like "12007084-1")
  const exact = knownItemsLower.get(stem.toLowerCase());
  if (exact) {
    return { itemNumber: exact, sortOrder: 0, contentType };
  }

  // 2. Strip trailing -N or _N sequence number (e.g. "02001030-1.jpg", "02001030-2.jpg")
  const seqMatch = /^(.+?)[-_](\d{1,3})$/.exec(stem);
  if (seqMatch) {
    const base = seqMatch[1]!.trim();
    const seq = Number.parseInt(seqMatch[2]!, 10);
    const matched = knownItemsLower.get(base.toLowerCase()) ?? base;
    return { itemNumber: matched, sortOrder: seq, contentType };
  }

  return { itemNumber: stem, sortOrder: 0, contentType };
}

// ---------------------------------------------------------------------------------------------
// Calls to Microsoft Graph: at most a few at a time for the whole server, with a time limit, and
// SharePoint's "slow down" answers (429/503) respected for every call, not just the one that got it.
// ---------------------------------------------------------------------------------------------

const GRAPH_PARALLEL = Math.min(8, Math.max(1, Number(process.env.SHAREPOINT_MAX_PARALLEL) || 2));
let graphActive = 0;
const graphWaiters: (() => void)[] = [];
let graphPausedUntil = 0;

function sleep(ms: number) {
  return new Promise<void>((resolve) => setTimeout(resolve, ms).unref?.());
}

async function graphSlot(priority: boolean): Promise<() => void> {
  while (graphActive >= GRAPH_PARALLEL) {
    await new Promise<void>((resolve) => (priority ? graphWaiters.unshift(resolve) : graphWaiters.push(resolve)));
  }
  graphActive++;
  let released = false;
  return () => {
    if (released) return;
    released = true;
    graphActive--;
    graphWaiters.shift()?.();
  };
}

/**
 * One Graph call, with its body read before the slot is given back (so big downloads count too).
 * Throttled or failed calls are tried again a few times; the answer is a normal Response.
 */
async function graphRequest(
  url: string,
  init: RequestInit = {},
  options: { priority?: boolean; timeoutMs?: number; maxBytes?: number } = {},
): Promise<Response> {
  const { priority = false, timeoutMs = 30_000, maxBytes = 60 * 1024 * 1024 } = options;
  for (let attempt = 1; ; attempt++) {
    const pause = graphPausedUntil - Date.now();
    if (pause > 0) await sleep(pause);
    const release = await graphSlot(priority);
    try {
      const res = await fetch(url, { ...init, signal: AbortSignal.timeout(timeoutMs) });
      if ((res.status === 429 || res.status === 503) && attempt < 4) {
        const retryAfter = Number(res.headers.get("retry-after"));
        const waitMs = Math.min(120_000, (Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter : 5 * attempt) * 1000);
        graphPausedUntil = Math.max(graphPausedUntil, Date.now() + waitMs);
        stats.throttled++;
        await res.body?.cancel().catch(() => {});
        continue;
      }
      const declared = Number(res.headers.get("content-length"));
      if (Number.isFinite(declared) && declared > maxBytes) {
        await res.body?.cancel().catch(() => {});
        throw new Error(`SharePoint file is larger than ${Math.round(maxBytes / 1048576)} MB`);
      }
      const body = Buffer.from(await res.arrayBuffer());
      return new Response(res.status === 204 || res.status === 304 ? null : body, { status: res.status, headers: res.headers });
    } catch (err) {
      if (attempt >= 3) throw err;
      await sleep(1000 * attempt);
    } finally {
      release();
    }
  }
}

// ---------------------------------------------------------------------------------------------
// The list of pictures in the SharePoint folder (file name → item number).
// Kept in memory, refreshed in the background, and saved to storage so a restarted server has it
// at once even if SharePoint is slow or down.
// ---------------------------------------------------------------------------------------------

const stats = {
  indexSource: "none" as "none" | "sharepoint" | "saved copy",
  indexError: null as string | null,
  copiesMade: 0,
  copiesFailed: 0,
  throttled: 0,
  lastCopyError: null as string | null,
  syncRunning: false,
  syncQueued: 0,
};

type IndexSnapshot = {
  format: 1;
  builtAt: number;
  driveId: string;
  files: DriveFile[];
  items: [string, SerializedSharePointImage[]][];
};

function toSnapshot(index: CachedIndex): IndexSnapshot {
  return {
    format: 1,
    builtAt: index.builtAt,
    driveId: index.driveId,
    files: [...index.byDriveItemId.values()],
    items: [...index.byItemLower.entries()],
  };
}

function fromSnapshot(s: IndexSnapshot): CachedIndex {
  return {
    builtAt: s.builtAt,
    driveId: s.driveId,
    byDriveItemId: new Map(s.files.map((f) => [f.id, f])),
    byItemLower: new Map(s.items),
  };
}

const INDEX_KEY = "index.json";

async function buildIndex(): Promise<CachedIndex | null> {
  if (!isConfigured()) return null;
  try {
    const token = await getAccessToken();
    const driveId = await getDocumentsDriveId(token);
    const headers = { Authorization: `Bearer ${token}` };

    // Load known catalog item numbers so filenames like "12007084-1.jpg" match accurately
    const catalog = await getCatalog();
    const knownItemsLower = new Map<string, string>();
    for (const part of catalog.parts) {
      knownItemsLower.set(part.itemNumber.toLowerCase(), part.itemNumber);
    }

    const folderPath = getFolderPath();
    const encodedPath = folderPath
      .split("/")
      .map((seg) => encodeURIComponent(seg))
      .join("/");

    let nextUrl: string | null =
      `https://graph.microsoft.com/v1.0/drives/${driveId}/root:/${encodedPath}:/children?$top=999&$select=id,name,file,cTag,eTag,lastModifiedDateTime`;

    const files: DriveFile[] = [];
    while (nextUrl) {
      const res = await graphRequest(nextUrl, { headers }, { priority: true });
      if (!res.ok) {
        throw new Error(`SharePoint folder listing failed (${res.status})`);
      }
      const data = (await res.json()) as {
        value?: { id: string; name: string; file?: { mimeType?: string }; cTag?: string; eTag?: string; lastModifiedDateTime?: string }[];
        "@odata.nextLink"?: string;
      };
      for (const item of data.value ?? []) {
        if (!item.file) continue;
        files.push({
          id: item.id,
          name: item.name,
          mimeType: item.file.mimeType || "application/octet-stream",
          version: versionTag(item.cTag, item.eTag, item.lastModifiedDateTime),
        });
      }
      nextUrl = data["@odata.nextLink"] ?? null;
    }

    const byItemLower = new Map<string, SerializedSharePointImage[]>();
    const byDriveItemId = new Map<string, DriveFile>();

    for (const f of files) {
      const parsed = parseImageFileName(f.name, knownItemsLower);
      if (!parsed) continue;
      byDriveItemId.set(f.id, { ...f, mimeType: f.mimeType.startsWith("image/") ? f.mimeType : parsed.contentType });
      const key = parsed.itemNumber.toLowerCase();
      const list = byItemLower.get(key) ?? [];
      list.push({
        id: `sp:${f.id}`,
        itemNumber: parsed.itemNumber,
        fileName: f.name,
        // Every picture is served as a JPEG copy of fixed size (see picture-renditions.ts).
        contentType: "image/jpeg",
        sortOrder: parsed.sortOrder,
        // The version makes the address change when the picture changes, so browsers may keep it for a year.
        url: `api/part-images/sp/${encodeURIComponent(f.id)}/file?v=${f.version}`,
        source: "sharepoint",
      });
      byItemLower.set(key, list);
    }

    for (const list of byItemLower.values()) {
      list.sort((a, b) => a.sortOrder - b.sortOrder || a.fileName.localeCompare(b.fileName));
    }

    indexCache = { builtAt: Date.now(), driveId, byItemLower, byDriveItemId };
    stats.indexSource = "sharepoint";
    stats.indexError = null;
    store
      .put(INDEX_KEY, Buffer.from(JSON.stringify(toSnapshot(indexCache))), "application/json")
      .catch((err) => console.warn("[pictures] Could not save the picture list:", err instanceof Error ? err.message : err));
    return indexCache;
  } catch (err) {
    stats.indexError = err instanceof Error ? err.message : String(err);
    console.warn("[pictures] Could not read the SharePoint picture folder; keeping the last list:", stats.indexError);
    return indexCache;
  }
}

function rebuildIndex(): Promise<CachedIndex | null> {
  if (!inflightIndex) {
    inflightIndex = buildIndex()
      .then((index) => {
        if (index) void syncAllPictures(index);
        return index;
      })
      .finally(() => {
        inflightIndex = null;
      });
  }
  return inflightIndex;
}

/**
 * Never makes a screen wait long: with a list in memory it answers at once (refreshing in the
 * background when old); with none yet it waits at most `waitMs` and then answers "no pictures".
 */
async function getIndex(waitMs = 8_000): Promise<CachedIndex | null> {
  if (!isConfigured()) return null;
  if (indexCache) {
    if (Date.now() - indexCache.builtAt > INDEX_TTL_MS) void rebuildIndex();
    return indexCache;
  }
  const building = rebuildIndex();
  return Promise.race([building, sleep(waitMs).then(() => indexCache)]);
}

// ---------------------------------------------------------------------------------------------
// Stored copies. Each SharePoint picture is read once per version, turned into the fixed sizes,
// and saved to storage. Screens are served from memory or storage; SharePoint is not involved.
// ---------------------------------------------------------------------------------------------

const safe = (s: string) => s.replace(/[^A-Za-z0-9_-]/g, "_");
const copyKey = (f: DriveFile, size: RenditionSize) => `${size}/${safe(f.id)}-${safe(f.version)}.jpg`;
/** Keys already in storage (filled at startup, then kept up to date). */
const stored = new Set<string>();
const makingCopies = new Map<string, Promise<void>>();

function hasAllCopies(f: DriveFile) {
  return RENDITION_SIZES.every((size) => stored.has(copyKey(f, size)));
}

/** Storage failing again and again (bucket missing or unreachable): stop background copies, keep serving. */
let storageFailuresInARow = 0;
const storageUsable = () => store.kind !== "none" && storageFailuresInARow < 3;

async function saveCopy(key: string, bytes: Buffer, keepInMemory: boolean) {
  // Background copies go straight to storage, so they do not push recently shown pictures out of memory.
  if (keepInMemory || !storageUsable()) imageCache.set(key, { bytes, contentType: "image/jpeg" });
  if (store.kind === "none") return;
  try {
    await store.put(key, bytes, "image/jpeg");
    stored.add(key);
    storageFailuresInARow = 0;
  } catch (err) {
    imageCache.set(key, { bytes, contentType: "image/jpeg" });
    if (++storageFailuresInARow === 3) {
      console.warn("[pictures] Picture storage is not reachable; pictures are made on demand and kept in memory until it is:", err instanceof Error ? err.message : err);
    }
  }
}

/** Makes every size of one picture (once, however many requests ask at the same time). */
function makeCopies(index: CachedIndex, f: DriveFile, priority: boolean): Promise<void> {
  const flightKey = `${f.id}:${f.version}`;
  const running = makingCopies.get(flightKey);
  if (running) return running;
  const job = (async () => {
    // Another server instance may have made them already.
    if (storageUsable() && !hasAllCopies(f)) {
      for (const size of RENDITION_SIZES) {
        const key = copyKey(f, size);
        if (stored.has(key)) continue;
        const existing = await store.get(key).catch(() => null);
        if (existing) {
          stored.add(key);
          imageCache.set(key, { bytes: existing, contentType: "image/jpeg" });
        }
      }
      if (hasAllCopies(f)) return;
    }
    const token = await getAccessToken();
    const headers = { Authorization: `Bearer ${token}` };
    const item = `https://graph.microsoft.com/v1.0/drives/${index.driveId}/items/${encodeURIComponent(f.id)}`;
    let copies: Record<RenditionSize, Buffer> | null = null;
    if (await loadSharp()) {
      const res = await graphRequest(`${item}/content`, { headers }, { priority, timeoutMs: 60_000 });
      if (!res.ok) throw new Error(`SharePoint download failed (${res.status}) for ${f.name}`);
      copies = await renderRenditions(Buffer.from(await res.arrayBuffer()));
    }
    if (!copies) {
      // Without the image library: SharePoint's own resized copy at the same sizes.
      copies = {} as Record<RenditionSize, Buffer>;
      for (const size of RENDITION_SIZES) {
        const { width, height } = RENDITIONS[size];
        const res = await graphRequest(`${item}/thumbnails/0/c${width}x${height}/content`, { headers }, { priority });
        if (!res.ok) throw new Error(`SharePoint resized copy failed (${res.status}) for ${f.name}`);
        copies[size] = Buffer.from(await res.arrayBuffer());
      }
    }
    const saving = Promise.all(RENDITION_SIZES.map((size) => saveCopy(copyKey(f, size), copies[size], priority)));
    // A user waiting for this picture gets it from memory now; the storage write finishes on its own.
    if (!priority) await saving;
    stats.copiesMade++;
  })()
    .catch((err) => {
      stats.copiesFailed++;
      stats.lastCopyError = err instanceof Error ? err.message : String(err);
      throw err;
    })
    .finally(() => makingCopies.delete(flightKey));
  makingCopies.set(flightKey, job);
  return job;
}

/** Background: makes the missing copies, a couple at a time. Users' own requests go first. */
async function syncAllPictures(index: CachedIndex): Promise<void> {
  if (stats.syncRunning || store.kind === "none") return;
  if ((process.env.PICTURE_SYNC ?? "").trim().toLowerCase() === "false") return;
  stats.syncRunning = true;
  try {
    const queue = [...index.byDriveItemId.values()].filter((f) => !hasAllCopies(f));
    stats.syncQueued = queue.length;
    if (queue.length) console.log(`[pictures] Making stored copies of ${queue.length} picture(s) in the background`);
    const workers = Array.from({ length: GRAPH_PARALLEL }, async () => {
      for (let f = queue.shift(); f && storageUsable(); f = queue.shift()) {
        stats.syncQueued = queue.length;
        await makeCopies(index, f, false).catch(() => {});
      }
    });
    await Promise.all(workers);
  } catch (err) {
    console.warn("[pictures] Background copy run stopped:", err instanceof Error ? err.message : err);
  } finally {
    stats.syncRunning = false;
    stats.syncQueued = 0;
  }
}

async function readCopy(f: DriveFile, size: RenditionSize): Promise<CachedImage | null> {
  const key = copyKey(f, size);
  const hit = imageCache.get(key);
  if (hit) return hit;
  if (!storageUsable()) return null;
  return imageCache.load(key, async () => {
    const bytes = await store.get(key).catch(() => null);
    if (bytes) stored.add(key);
    return bytes && { bytes, contentType: "image/jpeg" };
  });
}

let started = false;

/** Called once after the server listens. Everything here runs in the background and never throws. */
export function startPictureSync(): void {
  if (started) return;
  started = true;
  if (!isConfigured()) {
    console.log("[pictures] SharePoint is not configured; only uploaded pictures are shown.");
    return;
  }
  console.log(`[pictures] Stored picture copies: ${store.kind}`);
  void (async () => {
    try {
      for (const key of await store.list()) stored.add(key);
    } catch (err) {
      console.warn("[pictures] Could not list stored picture copies:", err instanceof Error ? err.message : err);
    }
    if (!indexCache) {
      try {
        const saved = await store.get(INDEX_KEY);
        if (saved && !indexCache) {
          indexCache = fromSnapshot(JSON.parse(saved.toString("utf8")) as IndexSnapshot);
          stats.indexSource = "saved copy";
        }
      } catch (err) {
        console.warn("[pictures] Could not read the saved picture list:", err instanceof Error ? err.message : err);
      }
    }
    await rebuildIndex().catch(() => null);
  })();
  setInterval(() => void rebuildIndex().catch(() => null), INDEX_TTL_MS).unref();
}

/** For the status page: what the picture service is doing. */
export async function getPictureStatus() {
  const sharp = await loadSharp();
  const files = indexCache ? [...indexCache.byDriveItemId.values()] : [];
  return {
    sharepointConfigured: isConfigured(),
    storage: store.kind,
    storageReachable: store.kind === "none" ? null : storageUsable(),
    imageLibrary: sharp ? "sharp" : "SharePoint resized copies",
    sizes: RENDITIONS,
    pictureList: {
      source: stats.indexSource,
      builtAt: indexCache ? new Date(indexCache.builtAt).toISOString() : null,
      pictures: files.length,
      lastError: stats.indexError,
    },
    copies: {
      ready: files.filter(hasAllCopies).length,
      missing: files.filter((f) => !hasAllCopies(f)).length,
      madeSinceStart: stats.copiesMade,
      failedSinceStart: stats.copiesFailed,
      lastError: stats.lastCopyError,
      backgroundRunning: stats.syncRunning,
      backgroundQueue: stats.syncQueued,
    },
    sharepointThrottledSinceStart: stats.throttled,
    memoryCacheMb: Math.round((imageCache.bytes / 1048576) * 10) / 10,
  };
}

export async function listSharePointImagesForItem(itemNumber: string): Promise<SerializedSharePointImage[]> {
  const index = await getIndex();
  if (!index) return [];
  return index.byItemLower.get(itemNumber.trim().toLowerCase()) ?? [];
}

export async function getSharePointPrimaryImages(itemNumbers: string[]): Promise<Record<string, SerializedSharePointImage>> {
  const index = await getIndex();
  if (!index) return {};
  const result: Record<string, SerializedSharePointImage> = {};
  for (const num of itemNumbers) {
    const list = index.byItemLower.get(num.trim().toLowerCase());
    if (list && list[0]) {
      result[num] = list[0];
    }
  }
  return result;
}

/**
 * Sends one picture at the asked size ("thumb", or "view" for everything larger).
 * From memory or storage; only a picture with no copy yet is made now (waiting at most 40 s).
 */
export async function streamSharePointImage(
  driveItemId: string,
  res: ExpressResponse,
  options: { size?: ImageSize; version?: string | null; ifNoneMatch?: string | null } = {},
): Promise<boolean> {
  const index = await getIndex();
  if (!index) return false;
  const meta = index.byDriveItemId.get(driveItemId);
  if (!meta) return false;
  const size: RenditionSize = options.size === "thumb" ? "thumb" : "view";
  const etag = `"${meta.version}-${size}"`;
  if (options.ifNoneMatch && options.ifNoneMatch.split(",").map((t) => t.trim()).includes(etag)) {
    res.setHeader("ETag", etag);
    res.status(304).end();
    return true;
  }
  let image = await readCopy(meta, size);
  if (!image) {
    const made = makeCopies(index, meta, true).then(
      () => true,
      () => false,
    );
    if (await Promise.race([made, sleep(40_000).then(() => false)])) {
      image = imageCache.get(copyKey(meta, size)) ?? (await readCopy(meta, size));
    }
  }
  if (!image) {
    res.setHeader("Cache-Control", "no-store");
    return false;
  }
  // The address carries the current version: the browser may keep it for a year. Older addresses: 1 hour.
  res.setHeader("Cache-Control", options.version === meta.version ? "private, max-age=31536000, immutable" : "private, max-age=3600");
  res.setHeader("ETag", etag);
  res.setHeader("Content-Type", image.contentType);
  res.setHeader("Content-Length", String(image.bytes.length));
  res.send(image.bytes);
  return true;
}

/**
 * Same fixed sizes for pictures uploaded in the app (stored once per upload). Returns null when the
 * image library is not available, and the caller then sends the uploaded file as it is.
 */
export async function getUploadedPictureCopy(
  imageId: number,
  size: RenditionSize,
  loadOriginal: () => Promise<Buffer>,
): Promise<CachedImage | null> {
  const key = `uploaded/${size}/${imageId}.jpg`;
  const hit = imageCache.get(key);
  if (hit) return hit;
  return imageCache.load(key, async () => {
    const saved = store.kind === "none" ? null : await store.get(key).catch(() => null);
    if (saved) return { bytes: saved, contentType: "image/jpeg" };
    const copies = await renderRenditions(await loadOriginal());
    if (!copies) return null;
    for (const s of RENDITION_SIZES) {
      const k = `uploaded/${s}/${imageId}.jpg`;
      if (s !== size) imageCache.set(k, { bytes: copies[s], contentType: "image/jpeg" });
      store.put(k, copies[s], "image/jpeg").catch(() => {});
    }
    return { bytes: copies[size], contentType: "image/jpeg" };
  });
}
