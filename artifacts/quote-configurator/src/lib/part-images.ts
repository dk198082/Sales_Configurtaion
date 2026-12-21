import { useEffect, useState } from "react";

export type PartImageItem = {
  id: number | string;
  itemNumber: string;
  fileName: string;
  contentType: string;
  sortOrder: number;
  url: string;
  source?: "local" | "sharepoint";
};

const baseUrl = () => (import.meta.env?.BASE_URL ?? "/");

/**
 * Address of a product picture. `size` picks a fixed-size copy (same 4:3 shape for every picture):
 * "thumb" (480 × 360) for lists, the proposal and the PDF; "view" (1600 × 1200) for the carousel
 * and enlarged previews. Works for SharePoint and uploaded pictures.
 */
export function resolvePartImageUrl(url: string, size?: "thumb" | "view"): string {
  const absolute = /^https?:\/\//i.test(url) || url.startsWith("/") ? url : `${baseUrl()}${url}`;
  // SharePoint and uploaded pictures both come in fixed sizes (thumb 480×360, view 1600×1200).
  if (!size || !/\/part-images\/(?:sp\/[^/?]+|\d+)\/file(?:\?|$)/.test(absolute)) return absolute;
  return `${absolute}${absolute.includes("?") ? "&" : "?"}size=${size}`;
}

const imagesCache = new Map<string, PartImageItem[]>();
const primaryCache = new Map<string, PartImageItem | null>();
const listeners = new Set<() => void>();

function notifyImageListeners() {
  for (const fn of listeners) fn();
}

export function setCachedPartImages(itemNumber: string, images: PartImageItem[]) {
  imagesCache.set(itemNumber, images);
  primaryCache.set(itemNumber, images[0] ?? null);
  notifyImageListeners();
}

export async function fetchPartImages(itemNumber: string): Promise<PartImageItem[]> {
  const res = await fetch(`${baseUrl()}api/part-images?itemNumber=${encodeURIComponent(itemNumber)}`);
  if (!res.ok) throw new Error("Could not load product pictures.");
  const data = (await res.json()) as { images: PartImageItem[] };
  setCachedPartImages(itemNumber, data.images);
  return data.images;
}

export async function fetchPrimaryPartImages(itemNumbers: string[]): Promise<Record<string, PartImageItem | null>> {
  const unique = [...new Set(itemNumbers.filter(Boolean))];
  if (unique.length === 0) return {};
  const res = await fetch(`${baseUrl()}api/part-images/primary`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemNumbers: unique }),
  });
  if (!res.ok) throw new Error("Could not load product thumbnails.");
  const data = (await res.json()) as { primaryByItem: Record<string, PartImageItem> };
  const result: Record<string, PartImageItem | null> = {};
  for (const num of unique) {
    const img = data.primaryByItem[num] ?? null;
    primaryCache.set(num, img);
    result[num] = img;
  }
  return result;
}

export async function uploadPartImage(itemNumber: string, file: File): Promise<PartImageItem> {
  const contentType = file.type || "image/png";
  const urlRes = await fetch(`${baseUrl()}api/part-images/upload-url`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      itemNumber,
      fileName: file.name,
      contentType,
      size: file.size,
    }),
  });
  if (!urlRes.ok) {
    const err = (await urlRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? "Could not start image upload.");
  }
  const { uploadURL, uploadPath, objectPath } = (await urlRes.json()) as { uploadURL: string; uploadPath?: string; objectPath: string };

  // Azure Blob: the file goes to this app's server (uploadPath), which stores it in the container.
  const putRes = await fetch(uploadPath ? `${baseUrl().replace(/\/$/, "")}${uploadPath}` : uploadURL, {
    method: "PUT",
    headers: { "Content-Type": contentType },
    body: file,
  });
  if (!putRes.ok) {
    const err = (await putRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? "Could not upload image file to storage.");
  }

  const saveRes = await fetch(`${baseUrl()}api/part-images`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      itemNumber,
      objectPath,
      fileName: file.name,
      contentType,
    }),
  });
  if (!saveRes.ok) {
    const err = (await saveRes.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? "Could not save image record.");
  }
  const { image } = (await saveRes.json()) as { image: PartImageItem };
  const current = imagesCache.get(itemNumber) ?? [];
  setCachedPartImages(itemNumber, [...current, image]);
  return image;
}

export async function reorderPartImages(itemNumber: string, imageIds: number[]): Promise<PartImageItem[]> {
  const res = await fetch(`${baseUrl()}api/part-images/reorder`, {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ itemNumber, imageIds }),
  });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? "Could not save image order.");
  }
  const data = (await res.json()) as { images: PartImageItem[] };
  setCachedPartImages(itemNumber, data.images);
  return data.images;
}

export async function deletePartImage(id: number, itemNumber: string): Promise<PartImageItem[]> {
  const res = await fetch(`${baseUrl()}api/part-images/${id}`, { method: "DELETE" });
  if (!res.ok) {
    const err = (await res.json().catch(() => null)) as { error?: string } | null;
    throw new Error(err?.error ?? "Could not delete image.");
  }
  const data = (await res.json()) as { images: PartImageItem[] };
  setCachedPartImages(itemNumber, data.images);
  return data.images;
}

export function usePartImages(itemNumber: string | null | undefined) {
  const [images, setImages] = useState<PartImageItem[]>(() => (itemNumber ? imagesCache.get(itemNumber) ?? [] : []));
  const [loading, setLoading] = useState(() => Boolean(itemNumber && !imagesCache.has(itemNumber)));
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!itemNumber) {
      setImages([]);
      setLoading(false);
      return;
    }
    let cancelled = false;
    const syncFromCache = () => {
      if (cancelled) return;
      if (imagesCache.has(itemNumber)) setImages(imagesCache.get(itemNumber)!);
    };
    listeners.add(syncFromCache);

    if (imagesCache.has(itemNumber)) {
      setImages(imagesCache.get(itemNumber)!);
      setLoading(false);
    } else {
      setLoading(true);
    }
    setError(null);

    fetchPartImages(itemNumber)
      .then((list) => { if (!cancelled) { setImages(list); setLoading(false); } })
      .catch((err) => { if (!cancelled) { setError(err instanceof Error ? err.message : "Could not load pictures."); setLoading(false); } });

    return () => {
      cancelled = true;
      listeners.delete(syncFromCache);
    };
  }, [itemNumber]);

  return { images, loading, error };
}

export function usePrimaryPartImages(itemNumbers: readonly string[]) {
  const key = [...new Set(itemNumbers.filter(Boolean))].sort().join("\0");
  const [byItem, setByItem] = useState<Record<string, PartImageItem | null>>(() => {
    const initial: Record<string, PartImageItem | null> = {};
    for (const num of itemNumbers) {
      if (primaryCache.has(num)) initial[num] = primaryCache.get(num)!;
    }
    return initial;
  });

  useEffect(() => {
    if (!key) {
      setByItem({});
      return;
    }
    let cancelled = false;
    const list = key.split("\0");
    const syncFromCache = () => {
      if (cancelled) return;
      const next: Record<string, PartImageItem | null> = {};
      for (const num of list) {
        if (primaryCache.has(num)) next[num] = primaryCache.get(num)!;
      }
      setByItem(next);
    };
    listeners.add(syncFromCache);
    syncFromCache();

    fetchPrimaryPartImages(list)
      .then((fetched) => { if (!cancelled) setByItem((prev) => ({ ...prev, ...fetched })); })
      .catch(() => {});

    return () => {
      cancelled = true;
      listeners.delete(syncFromCache);
    };
  }, [key]);

  return byItem;
}
