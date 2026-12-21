/**
 * Fixed-size copies of each product picture. Every picture is fitted, uncropped, onto a white
 * 4:3 canvas, so all pictures have the same shape and size on every screen and in the PDF.
 *
 * thumb  480 × 360: lists (shown at 128 × 96, sharp on 2x/3x screens), proposal document, PDF.
 * view  1600 × 1200: enlarge dialogs, the add-item carousel, the "full" picture.
 */
export const RENDITIONS = {
  thumb: { width: 480, height: 360, quality: 82 },
  view: { width: 1600, height: 1200, quality: 82 },
} as const;

export type RenditionSize = keyof typeof RENDITIONS;
export const RENDITION_SIZES = Object.keys(RENDITIONS) as RenditionSize[];

type Sharp = typeof import("sharp");
let sharpPromise: Promise<Sharp | null> | null = null;

/** sharp is loaded only when first needed; if it cannot load, the server still runs (see fallback). */
export function loadSharp(): Promise<Sharp | null> {
  if (!sharpPromise) {
    sharpPromise = import("sharp")
      .then((m) => {
        const sharp = ((m as unknown as { default?: Sharp }).default ?? m) as Sharp;
        // Low memory: one picture at a time per worker, no internal file cache.
        sharp.cache(false);
        sharp.concurrency(1);
        return sharp;
      })
      .catch((err) => {
        console.warn("[pictures] Image library could not load; using SharePoint's own resized copies:", err instanceof Error ? err.message : err);
        return null;
      });
  }
  return sharpPromise;
}

/** Makes every size from one original. Returns null when the image library is not available. */
export async function renderRenditions(original: Buffer): Promise<Record<RenditionSize, Buffer> | null> {
  const sharp = await loadSharp();
  if (!sharp) return null;
  const fit = (input: Buffer, size: RenditionSize) => {
    const { width, height, quality } = RENDITIONS[size];
    return sharp(input, { failOn: "none" })
      .rotate() // honour the camera's orientation
      .resize(width, height, { fit: "contain", background: "#ffffff" })
      .flatten({ background: "#ffffff" }) // transparent PNGs get a white background
      .jpeg({ quality, mozjpeg: true })
      .toBuffer();
  };
  // The big original is decoded once; the small size is made from the large copy (same 4:3 canvas).
  const view = await fit(original, "view");
  const thumb = await fit(view, "thumb");
  return { view, thumb };
}
