import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { resolvePartImageUrl, type PartImageItem } from "@/lib/part-images";

export function PartImageCarousel({ images, itemNumber }: {
  images: PartImageItem[];
  itemNumber: string;
}) {
  const [index, setIndex] = useState(0);
  useEffect(() => { setIndex(0); }, [itemNumber, images.length]);

  if (images.length === 0) return null;
  const safeIndex = Math.min(index, images.length - 1);
  const current = images[safeIndex]!;

  return (
    <div
      data-testid="quantity-part-image-carousel"
      className="w-full flex flex-col items-center gap-2"
    >
      <div className="flex h-52 w-full items-center justify-center overflow-hidden rounded-md border border-border bg-card p-2">
        <img
          src={resolvePartImageUrl(current.url, "view")}
          alt={`${itemNumber} picture ${safeIndex + 1} of ${images.length}`}
          className="max-h-full max-w-full object-contain"
        />
      </div>
      {images.length > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button
            type="button"
            data-testid="button-part-image-prev"
            aria-label="Previous picture"
            onClick={() => setIndex((i) => (i - 1 + images.length) % images.length)}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-muted"
          >
            <ChevronLeft className="h-4 w-4" />
          </button>
          <span className="font-mono text-xs text-muted-foreground min-w-[3.5rem] text-center">
            {safeIndex + 1} / {images.length}
          </span>
          <button
            type="button"
            data-testid="button-part-image-next"
            aria-label="Next picture"
            onClick={() => setIndex((i) => (i + 1) % images.length)}
            className="inline-flex h-7 w-7 cursor-pointer items-center justify-center rounded-full border border-border bg-card text-foreground shadow-sm hover:bg-muted"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        </div>
      )}
    </div>
  );
}
