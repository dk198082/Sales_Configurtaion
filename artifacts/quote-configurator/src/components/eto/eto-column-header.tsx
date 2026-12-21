/** Copied from the ETO Request app (ETO Tracker) so the ETO Requests grid works the same here. */
import { useRef, type ReactNode } from "react";
import { ArrowDown, ArrowUp, ArrowUpDown, Filter } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Input } from "@/components/ui/input";
import { MAX_COLUMN_WIDTH, MIN_COLUMN_WIDTH } from "@/lib/eto-grid-columns";

export function EtoColumnHeader({ title, value, onChange, type = "text", active, children, width, onResize, onResetWidth, sortDirection, onSort }: {
  title: string;
  value?: string;
  onChange?: (value: string) => void;
  type?: "text" | "date";
  active?: boolean;
  children?: ReactNode;
  width?: number;
  onResize?: (width: number) => void;
  onResetWidth?: () => void;
  sortDirection?: "asc" | "desc";
  onSort?: () => void;
}) {
  const drag = useRef<{ x: number; width: number } | null>(null);
  const SortIcon = sortDirection === "asc" ? ArrowUp : sortDirection === "desc" ? ArrowDown : ArrowUpDown;
  return (
    <th scope="col" aria-sort={sortDirection === "asc" ? "ascending" : sortDirection === "desc" ? "descending" : "none"}
      className="relative whitespace-nowrap px-3 py-2.5 text-left text-xs font-semibold uppercase tracking-wide text-muted-foreground bg-muted/40 border-b border-border">
      <div className="flex min-w-0 items-center gap-1 pr-2">
      {onSort ? <button type="button" onClick={onSort} title={`Sort ${title}${sortDirection ? ` (currently ${sortDirection === "asc" ? "ascending" : "descending"})` : ""}`}
        aria-label={`Sort ${title}`} className="inline-flex min-w-0 items-center gap-1 rounded p-1 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
        <span className="truncate">{title}</span><SortIcon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      </button> : <span className="truncate">{title}</span>}
      <Popover>
        <PopoverTrigger asChild>
          <button type="button" aria-label={`Filter ${title}`} aria-pressed={active ?? !!value}
            className={`inline-flex items-center gap-2 rounded px-1 py-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${(active ?? !!value) ? "bg-primary/15 text-primary" : "hover:bg-muted"}`}>
            <Filter className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        <PopoverContent align="start" collisionPadding={12}
          className="z-50 w-72 space-y-3 p-4 text-sm font-normal normal-case tracking-normal text-foreground">
          <div className="font-semibold">{title}</div>
          {onChange && <Input aria-label={`Filter ${title} value`} type={type} value={value ?? ""}
            placeholder={`Filter ${title}…`} onChange={event => onChange(event.target.value)} />}
          {value && onChange && <button type="button" className="text-xs text-primary underline" onClick={() => onChange("")}>Clear {title} filter</button>}
          {children}
        </PopoverContent>
      </Popover>
      </div>
      {onResize && <button type="button" role="separator" aria-orientation="vertical" aria-label={`Resize ${title} column`}
        aria-valuemin={MIN_COLUMN_WIDTH} aria-valuemax={MAX_COLUMN_WIDTH} aria-valuenow={width} title="Drag to resize. Arrow keys adjust width. Double-click to reset."
        className="absolute inset-y-0 right-0 z-10 w-2 cursor-col-resize touch-none border-r border-border hover:border-primary hover:bg-primary/10 focus-visible:bg-primary/20 focus-visible:outline-none"
        onPointerDown={event => {
          if (event.button !== 0) return;
          event.preventDefault();
          drag.current = { x: event.clientX, width: width ?? event.currentTarget.parentElement!.getBoundingClientRect().width };
          event.currentTarget.setPointerCapture(event.pointerId);
        }}
        onPointerMove={event => {
          if (drag.current) onResize(Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, Math.round(drag.current.width + event.clientX - drag.current.x))));
        }}
        onPointerUp={() => { drag.current = null; }}
        onPointerCancel={() => { drag.current = null; }}
        onLostPointerCapture={() => { drag.current = null; }}
        onDoubleClick={onResetWidth}
        onKeyDown={event => {
          if (event.key === "ArrowLeft" || event.key === "ArrowRight" || event.key === "Home" || event.key === "End") {
            event.preventDefault();
            onResize(event.key === "Home" ? MIN_COLUMN_WIDTH : event.key === "End" ? MAX_COLUMN_WIDTH :
              Math.max(MIN_COLUMN_WIDTH, Math.min(MAX_COLUMN_WIDTH, (width ?? MIN_COLUMN_WIDTH) + (event.key === "ArrowRight" ? 16 : -16))));
          }
        }} />}
    </th>
  );
}
