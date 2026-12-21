/**
 * Small in-memory cache for image bytes, bounded by total size (least recently used goes first),
 * with single-flight loading so many requests for the same picture cause one download.
 */

export type CachedImage = { bytes: Buffer; contentType: string };

export class ImageCache {
  private readonly entries = new Map<string, CachedImage>();
  private readonly inflight = new Map<string, Promise<CachedImage | null>>();
  private total = 0;

  constructor(private readonly maxBytes: number) {}

  get size() { return this.entries.size; }
  get bytes() { return this.total; }

  has(key: string) { return this.entries.has(key); }

  get(key: string): CachedImage | undefined {
    const hit = this.entries.get(key);
    if (!hit) return undefined;
    // refresh recency
    this.entries.delete(key);
    this.entries.set(key, hit);
    return hit;
  }

  set(key: string, value: CachedImage) {
    if (value.bytes.length > this.maxBytes) return;
    const old = this.entries.get(key);
    if (old) { this.total -= old.bytes.length; this.entries.delete(key); }
    this.entries.set(key, value);
    this.total += value.bytes.length;
    for (const [k, v] of this.entries) {
      if (this.total <= this.maxBytes) break;
      this.entries.delete(k);
      this.total -= v.bytes.length;
    }
  }

  /** Returns the cached image, or loads it once however many callers ask at the same time. */
  async load(key: string, loader: () => Promise<CachedImage | null>): Promise<CachedImage | null> {
    const hit = this.get(key);
    if (hit) return hit;
    const running = this.inflight.get(key);
    if (running) return running;
    const p = loader()
      .then((value) => { if (value) this.set(key, value); return value; })
      .finally(() => { this.inflight.delete(key); });
    this.inflight.set(key, p);
    return p;
  }
}

/** Picture sizes the screens ask for. */
export type ImageSize = "thumb" | "view" | "full";

export function parseImageSize(raw: unknown): ImageSize {
  return raw === "thumb" || raw === "view" ? raw : "full";
}

/**
 * Microsoft Graph thumbnail ids, best first. A custom size ("c320x320") scales the picture to fit
 * that box without cropping; the named sizes are the fallbacks.
 */
export const GRAPH_THUMBNAIL_SIZES: Record<Exclude<ImageSize, "full">, string[]> = {
  thumb: ["c320x320", "medium", "large"],
  view: ["c1280x1280", "large"],
};

/** Short stable version tag for a file (changes when SharePoint's cTag/eTag changes). */
export function versionTag(...parts: (string | null | undefined)[]): string {
  const text = parts.filter(Boolean).join("|");
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}
