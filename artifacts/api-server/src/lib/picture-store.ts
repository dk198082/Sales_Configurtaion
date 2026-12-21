import { promises as fs } from "node:fs";
import path from "node:path";
import {
  blobStorageConfigured,
  downloadAttachmentBuffer,
  listBlobNames,
  uploadAttachmentBuffer,
} from "./attachment-storage";

/**
 * Where the app keeps its own copies of product pictures, made once from SharePoint.
 *
 * - Azure Blob Storage (the same container as attachments, under "picture-copies/") when the
 *   AZURE_STORAGE_* secrets are set. Shared by every server instance and kept across restarts and
 *   deployments, so SharePoint is read once per picture version, not per visitor.
 * - A local folder when PICTURE_CACHE_DIR is set (development without Blob Storage).
 * - Otherwise nothing is kept: copies are made again after a restart.
 *
 * A storage failure never reaches the user as an error: the picture is made again from SharePoint.
 */
export interface PictureStore {
  readonly kind: "azure-blob" | "disk" | "none";
  get(key: string): Promise<Buffer | null>;
  put(key: string, bytes: Buffer, contentType: string): Promise<void>;
  /** All keys under the store (used once at startup to know which copies already exist). */
  list(): Promise<string[]>;
}

const BLOB_PICTURE_PREFIX = "picture-copies/";

class BlobStore implements PictureStore {
  readonly kind = "azure-blob" as const;

  async get(key: string): Promise<Buffer | null> {
    return downloadAttachmentBuffer(BLOB_PICTURE_PREFIX + key);
  }

  async put(key: string, bytes: Buffer, contentType: string): Promise<void> {
    await uploadAttachmentBuffer(BLOB_PICTURE_PREFIX + key, bytes, contentType);
  }

  async list(): Promise<string[]> {
    return listBlobNames(BLOB_PICTURE_PREFIX);
  }
}

class DiskStore implements PictureStore {
  readonly kind = "disk" as const;
  constructor(private readonly root: string) {}

  private full(key: string) {
    return path.join(this.root, ...key.split("/"));
  }

  async get(key: string): Promise<Buffer | null> {
    try {
      return await fs.readFile(this.full(key));
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === "ENOENT") return null;
      throw err;
    }
  }

  async put(key: string, bytes: Buffer): Promise<void> {
    const file = this.full(key);
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.tmp`;
    await fs.writeFile(tmp, bytes);
    await fs.rename(tmp, file);
  }

  async list(): Promise<string[]> {
    const out: string[] = [];
    const walk = async (dir: string, rel: string) => {
      let entries: import("node:fs").Dirent[];
      try {
        entries = await fs.readdir(dir, { withFileTypes: true });
      } catch {
        return;
      }
      for (const e of entries) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) await walk(path.join(dir, e.name), r);
        else if (!e.name.endsWith(".tmp")) out.push(r);
      }
    };
    await walk(this.root, "");
    return out;
  }
}

class NoStore implements PictureStore {
  readonly kind = "none" as const;
  async get() {
    return null;
  }
  async put() {}
  async list() {
    return [];
  }
}

export function createPictureStore(env: NodeJS.ProcessEnv = process.env): PictureStore {
  const disk = env.PICTURE_CACHE_DIR?.trim();
  if ((env.PICTURE_STORAGE ?? "").trim().toLowerCase() === "none") return new NoStore();
  if (disk) return new DiskStore(disk);
  if (blobStorageConfigured(env)) return new BlobStore();
  return new NoStore();
}
