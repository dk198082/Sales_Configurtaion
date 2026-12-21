import { Fragment, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { GripVertical } from "lucide-react";
import { quoteItemKey, type QuoteItem } from "@/lib/quote-items";

export type QuoteLinePlacement = { beforeLineKey: string | null };

function PreviewRow({ lineNumber, item, onSelect, rowRef }: {
  lineNumber: number;
  item: QuoteItem;
  onSelect: () => void;
  rowRef: (el: HTMLButtonElement | null) => void;
}) {
  return (
    <button
      ref={rowRef}
      type="button"
      onClick={onSelect}
      title={item.description}
      className="flex h-9 w-full min-w-0 cursor-pointer items-center gap-3 overflow-hidden px-3 text-left text-sm transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
    >
      <span className="w-12 shrink-0 text-xs font-semibold text-muted-foreground">Line {lineNumber}</span>
      <div className="min-w-0 flex-1 truncate">
        <span className="font-mono font-semibold text-foreground">{item.itemNumber}</span>
        {item.configurationCode && <span className="ml-1 font-mono text-xs text-muted-foreground">/ {item.configurationCode}</span>}
        <span className="ml-2 text-muted-foreground">{item.description}</span>
      </div>
    </button>
  );
}

function InsertionRow({ lineNumber, maxLine, dragging, rowRef, onPointerDown, onKeyDown }: {
  lineNumber: number;
  maxLine: number;
  dragging: boolean;
  rowRef: React.RefObject<HTMLDivElement | null>;
  onPointerDown: (event: PointerEvent<HTMLDivElement>) => void;
  onKeyDown: (event: KeyboardEvent<HTMLDivElement>) => void;
}) {
  return (
    <div
      ref={rowRef}
      role="slider"
      tabIndex={0}
      aria-label="Drag to choose insertion line"
      aria-valuemin={1}
      aria-valuemax={maxLine}
      aria-valuenow={lineNumber}
      data-testid="quote-line-insertion-marker"
      onPointerDown={onPointerDown}
      onKeyDown={onKeyDown}
      className={`flex h-9 touch-none select-none items-center gap-2 bg-primary/15 px-3 text-xs font-semibold text-primary outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring ${dragging ? "cursor-grabbing bg-primary/25" : "cursor-grab hover:bg-primary/20"}`}
    >
      <GripVertical aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
      <span className="w-12 shrink-0">Line {lineNumber}</span>
      <span className="truncate">New line inserted here</span>
      <span className="ml-auto shrink-0 text-[11px] font-normal text-primary/80">Drag to move</span>
    </div>
  );
}

export function QuoteLinePosition({ lines, selected, error, needsOptions, onChoose, onBack, onCancel }: {
  lines: QuoteItem[];
  selected: QuoteLinePlacement | null;
  error: string | null;
  needsOptions: boolean;
  onChoose: (placement: QuoteLinePlacement) => void;
  onBack: () => void;
  onCancel: () => void;
}) {
  const initial = selected?.beforeLineKey ? lines.findIndex((item) => quoteItemKey(item) === selected.beforeLineKey) + 1 : lines.length + 1;
  const [value, setValue] = useState(String(initial || lines.length + 1));
  const [validationError, setValidationError] = useState<string | null>(null);
  const [dragPointerId, setDragPointerId] = useState<number | null>(null);
  const markerRef = useRef<HTMLDivElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);
  const rowRefs = useRef(new Map<number, HTMLButtonElement>());
  const pointerY = useRef(0);

  const maxLine = lines.length + 1;
  const number = Number(value);
  const valid = /^\d+$/.test(value) && Number.isSafeInteger(number) && number >= 1 && number <= maxLine;
  const target = valid ? lines[number - 1] : undefined;
  const button = "cursor-pointer rounded-sm border border-border px-4 py-2 text-sm hover:bg-muted";

  const positionAt = (clientY: number) => {
    let pos = 1;
    for (let i = 0; i < lines.length; i++) {
      const el = rowRefs.current.get(i);
      if (!el) continue;
      const rect = el.getBoundingClientRect();
      if (clientY > rect.top + rect.height / 2) pos = i + 2;
    }
    return pos;
  };

  const selectLine = (nextLine: number) => {
    const clamped = Math.max(1, Math.min(maxLine, nextLine));
    setValue(String(clamped));
    setValidationError(null);
  };

  const onMarkerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    pointerY.current = event.clientY;
    setDragPointerId(event.pointerId);
  };

  const onMarkerKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowUp") {
      event.preventDefault();
      selectLine((valid ? number : maxLine) - 1);
    } else if (event.key === "ArrowDown") {
      event.preventDefault();
      selectLine((valid ? number : 1) + 1);
    }
  };

  // Track drag on window so moving the insertion bar across multiple rows never loses the drag.
  useEffect(() => {
    if (dragPointerId === null) return;
    const handleMove = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== dragPointerId) return;
      pointerY.current = event.clientY;
      const nextPos = positionAt(event.clientY);
      setValue((current) => (current === String(nextPos) ? current : String(nextPos)));
      setValidationError(null);
    };
    const handleEnd = (event: globalThis.PointerEvent) => {
      if (event.pointerId !== dragPointerId) return;
      setDragPointerId(null);
    };
    window.addEventListener("pointermove", handleMove);
    window.addEventListener("pointerup", handleEnd);
    window.addEventListener("pointercancel", handleEnd);
    let frame: number;
    const tick = () => {
      const container = listRef.current;
      if (container) {
        const rect = container.getBoundingClientRect();
        const y = pointerY.current;
        const edge = 36;
        const delta = y < rect.top + edge
          ? -Math.min(12, Math.ceil((rect.top + edge - y) / 3))
          : y > rect.bottom - edge
            ? Math.min(12, Math.ceil((y - (rect.bottom - edge)) / 3))
            : 0;
        if (delta !== 0) {
          container.scrollTop += delta;
          const nextPos = positionAt(y);
          setValue((current) => (current === String(nextPos) ? current : String(nextPos)));
        }
      }
      frame = window.requestAnimationFrame(tick);
    };
    frame = window.requestAnimationFrame(tick);
    return () => {
      window.removeEventListener("pointermove", handleMove);
      window.removeEventListener("pointerup", handleEnd);
      window.removeEventListener("pointercancel", handleEnd);
      window.cancelAnimationFrame(frame);
    };
  }, [dragPointerId, lines.length]);

  useEffect(() => {
    if (valid && dragPointerId === null) {
      markerRef.current?.scrollIntoView?.({ block: "nearest" });
    }
  }, [valid, number, dragPointerId]);

  return <form className="min-w-0 space-y-4" noValidate data-testid="quote-line-position" onSubmit={(event) => {
    event.preventDefault();
    if (!valid) { setValidationError(`Choose a line number from 1 to ${maxLine}.`); return; }
    onChoose({ beforeLineKey: target ? quoteItemKey(target) : null });
  }}>
    <label className="block space-y-2 text-sm font-medium">
      <span>Line number</span>
      <input autoFocus type="text" inputMode="numeric" autoComplete="off" value={value} data-testid="input-quote-line-number"
        aria-invalid={!valid} aria-describedby="quote-line-position-help"
        onFocus={(event) => event.currentTarget.select()}
        onChange={(event) => { setValue(event.target.value); setValidationError(null); }}
        className="block w-full rounded-sm border border-input bg-background p-2 font-normal focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring" />
    </label>
    <div id="quote-line-position-help" className="min-w-0 space-y-2">
      {!valid ? (
        <p className="text-sm text-muted-foreground">Choose a line number from 1 to {maxLine}.</p>
      ) : lines.length === 0 ? (
        <p className="text-sm text-muted-foreground">Line 1: first line of proposal.</p>
      ) : (
        <div
          ref={listRef}
          className={`max-h-72 min-w-0 divide-y divide-border overflow-x-hidden overflow-y-auto rounded-md border border-border bg-card ${dragPointerId !== null ? "cursor-grabbing select-none" : ""}`}
        >
            {lines.map((item, index) => (
              <Fragment key={quoteItemKey(item)}>
                {number === index + 1 && (
                  <InsertionRow
                    lineNumber={number}
                    maxLine={maxLine}
                    dragging={dragPointerId !== null}
                    rowRef={markerRef}
                    onPointerDown={onMarkerDown}
                    onKeyDown={onMarkerKeyDown}
                  />
                )}
                <PreviewRow
                  lineNumber={index + 1}
                  item={item}
                  rowRef={(el) => {
                    if (el) rowRefs.current.set(index, el);
                    else rowRefs.current.delete(index);
                  }}
                  onSelect={() => selectLine(index + 1)}
                />
              </Fragment>
            ))}
            {number === maxLine ? (
              <InsertionRow
                lineNumber={number}
                maxLine={maxLine}
                dragging={dragPointerId !== null}
                rowRef={markerRef}
                onPointerDown={onMarkerDown}
                onKeyDown={onMarkerKeyDown}
              />
            ) : (
              <button
                type="button"
                onClick={() => selectLine(maxLine)}
                className="flex h-9 w-full cursor-pointer items-center gap-3 px-3 text-left text-xs text-muted-foreground transition-colors hover:bg-muted/40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
              >
                <span className="w-12 shrink-0 font-semibold">Line {maxLine}</span>
                <span className="truncate">Insert at end of proposal</span>
              </button>
            )}
        </div>
      )}
    </div>
    {(validationError || error) && <p role="alert" className="text-sm text-destructive">{validationError || error}</p>}
    <div className="flex justify-end gap-2">
      <button type="button" onClick={onBack} className={button}>Back</button>
      <button type="button" onClick={onCancel} className={button}>Cancel</button>
      <button type="submit" data-testid="button-confirm-line-position" className={`${button} bg-primary text-primary-foreground hover:bg-primary/90`}>
        {needsOptions ? "Continue to Line Options" : "Add to Proposal"}
      </button>
    </div>
  </form>;
}
