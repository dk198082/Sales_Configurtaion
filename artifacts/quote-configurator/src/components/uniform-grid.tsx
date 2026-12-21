import { useEffect, useMemo, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import { ChevronLeft, ChevronRight, Download, Filter, Search } from "lucide-react";
import { cn } from "@/lib/utils";

export const MIN_GRID_COL_WIDTH = 90;
export const MAX_GRID_COL_WIDTH = 720;
export const UNIFORM_GRID_ROW_CLASS = "h-12 transition-colors hover:bg-muted/25";
export const UNIFORM_GRID_CELL_CLASS = "px-3 py-2 border-b border-border text-[13px] leading-tight align-middle overflow-hidden";

export function useDebouncedValue<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setDebounced(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return debounced;
}

export function measureGridTextWidth(
  texts: string[],
  font: string,
  paddingPx: number,
  minPx = MIN_GRID_COL_WIDTH,
  maxPx = MAX_GRID_COL_WIDTH,
): number {
  let maxText = 0;
  if (typeof document !== "undefined") {
    const canvas = document.createElement("canvas");
    const ctx = canvas.getContext("2d");
    if (ctx) {
      ctx.font = font;
      for (const text of texts) {
        const w = ctx.measureText(text).width;
        if (w > maxText) maxText = w;
      }
      return Math.round(Math.min(maxPx, Math.max(minPx, maxText + paddingPx)));
    }
  }
  for (const text of texts) {
    const est = text.length * 7.2;
    if (est > maxText) maxText = est;
  }
  return Math.round(Math.min(maxPx, Math.max(minPx, maxText + paddingPx)));
}

export function useResizableColumns(
  storageKey: string,
  defaultWidths: Record<string, number>,
  autoFitOverrides?: Record<string, number>,
) {
  const [customWidths, setCustomWidths] = useState<Record<string, number>>(() => {
    try {
      const raw = window.localStorage.getItem(storageKey);
      if (!raw) return {};
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== "object") return {};
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === "number" && Number.isFinite(v) && v >= MIN_GRID_COL_WIDTH && v <= MAX_GRID_COL_WIDTH) {
          clean[k] = Math.round(v);
        }
      }
      return clean;
    } catch {
      return {};
    }
  });

  useEffect(() => {
    try {
      if (Object.keys(customWidths).length === 0) {
        window.localStorage.removeItem(storageKey);
      } else {
        window.localStorage.setItem(storageKey, JSON.stringify(customWidths));
      }
    } catch {
      // Ignore storage failures.
    }
  }, [storageKey, customWidths]);

  const effectiveWidths = useMemo(() => {
    const out: Record<string, number> = {};
    for (const key of Object.keys(defaultWidths)) {
      out[key] = customWidths[key] ?? autoFitOverrides?.[key] ?? defaultWidths[key]!;
    }
    return out;
  }, [defaultWidths, customWidths, autoFitOverrides]);

  const totalTableWidth = useMemo(
    () => Object.values(effectiveWidths).reduce((sum, w) => sum + w, 0),
    [effectiveWidths],
  );

  function startResize(key: string, event: ReactMouseEvent) {
    event.preventDefault();
    event.stopPropagation();
    const startX = event.clientX;
    const startWidth = effectiveWidths[key] ?? defaultWidths[key] ?? 140;
    const prevUserSelect = document.body.style.userSelect;
    const prevCursor = document.body.style.cursor;
    document.body.style.userSelect = "none";
    document.body.style.cursor = "col-resize";

    const onMove = (moveEvent: MouseEvent) => {
      const nextWidth = Math.round(
        Math.min(MAX_GRID_COL_WIDTH, Math.max(MIN_GRID_COL_WIDTH, startWidth + (moveEvent.clientX - startX))),
      );
      setCustomWidths((prev) => (prev[key] === nextWidth ? prev : { ...prev, [key]: nextWidth }));
    };
    const onUp = () => {
      document.body.style.userSelect = prevUserSelect;
      document.body.style.cursor = prevCursor;
      window.removeEventListener("mousemove", onMove);
      window.removeEventListener("mouseup", onUp);
    };
    window.addEventListener("mousemove", onMove);
    window.addEventListener("mouseup", onUp);
  }

  function setColumnWidth(key: string, width: number) {
    setCustomWidths((prev) => ({
      ...prev,
      [key]: Math.round(Math.min(MAX_GRID_COL_WIDTH, Math.max(MIN_GRID_COL_WIDTH, width))),
    }));
  }

  const hasCustomWidths = Object.keys(customWidths).length > 0;
  const resetWidths = () => setCustomWidths({});

  return {
    effectiveWidths,
    totalTableWidth,
    hasCustomWidths,
    startResize,
    setColumnWidth,
    resetWidths,
  };
}

export async function downloadExcelFile(url: string, filename: string): Promise<void> {
  const res = await fetch(url);
  if (!res.ok) throw new Error("Excel export failed.");
  const blob = await res.blob();
  const objectUrl = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = objectUrl;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(objectUrl);
}

export function UniformGridSearchBar({
  value,
  onChange,
  placeholder,
  testId,
  rightSlot,
  inline = false,
  className,
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  testId: string;
  rightSlot?: ReactNode;
  inline?: boolean;
  className?: string;
}) {
  const inputBox = (
    <div className={cn("relative min-w-[220px] flex-1 max-w-md", inline && "flex-none w-full sm:w-[448px]", className)}>
      <Search
        aria-hidden="true"
        className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground"
      />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        data-testid={testId}
        className="h-9 w-full rounded-sm border border-input bg-card pl-9 pr-3 text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  );

  if (inline) return inputBox;

  return (
    <div className="mt-4 flex flex-wrap items-center justify-between gap-3 shrink-0">
      {inputBox}
      {rightSlot}
    </div>
  );
}

export function UniformGridToolbar({
  countText,
  isFetching,
  hasFilters,
  onClearFilters,
  hasCustomWidths,
  onResetWidths,
  exporting,
  exportDisabled,
  onExportExcel,
  exportTestId,
  toolbarTestId,
}: {
  countText: string;
  isFetching?: boolean;
  hasFilters: boolean;
  onClearFilters: () => void;
  hasCustomWidths: boolean;
  onResetWidths: () => void;
  exporting: boolean;
  exportDisabled?: boolean;
  onExportExcel: () => void;
  exportTestId: string;
  toolbarTestId: string;
}) {
  return (
    <div
      data-testid={toolbarTestId}
      className="h-10 shrink-0 border-b border-border bg-card px-4 flex items-center justify-between gap-3 font-mono text-[11px] text-muted-foreground"
    >
      <div className="flex items-center gap-3 min-w-0">
        <span data-testid="text-result-count">{countText}</span>
        {isFetching && <span aria-label="Updating results" className="h-1.5 w-1.5 rounded-full bg-accent animate-pulse" />}
        {hasFilters && (
          <button
            type="button"
            data-testid="button-reset-filters"
            onClick={onClearFilters}
            className="text-accent hover:underline cursor-pointer"
          >
            Clear all filters
          </button>
        )}
        {hasCustomWidths && (
          <button
            type="button"
            data-testid="button-reset-col-widths"
            onClick={onResetWidths}
            className="text-accent hover:underline cursor-pointer"
          >
            Reset column widths
          </button>
        )}
      </div>
      <button
        type="button"
        data-testid={exportTestId}
        disabled={exporting || exportDisabled}
        onClick={onExportExcel}
        className="inline-flex h-7 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 font-sans text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Download aria-hidden="true" className="h-3.5 w-3.5" />
        {exporting ? "Exporting…" : "Export to Excel"}
      </button>
    </div>
  );
}

export function UniformColumnHeader({
  columnKey,
  label,
  value,
  onChange,
  options,
  disabled,
  placeholder = "Filter…",
  title,
  align = "left",
  filterable = true,
  onStartResize,
  onAutoFit,
}: {
  columnKey: string;
  label: string;
  value?: string;
  onChange?: (value: string) => void;
  options?: string[];
  disabled?: boolean;
  placeholder?: string;
  title?: string;
  align?: "left" | "right";
  filterable?: boolean;
  onStartResize: (key: string, event: ReactMouseEvent) => void;
  onAutoFit?: (key: string) => void;
}) {
  const active = Boolean(value);
  return (
    <th
      scope="col"
      className={cn(
        "relative px-3 py-2.5 align-bottom font-normal bg-muted/40 border-b border-border overflow-hidden",
        align === "right" ? "text-right" : "text-left",
      )}
    >
      <label
        htmlFor={filterable ? `filter-${columnKey}` : undefined}
        className={cn(
          "flex items-center gap-1.5 mb-1.5 min-h-5 text-xs font-semibold uppercase tracking-wide text-muted-foreground",
          align === "right" ? "justify-end" : "justify-between",
        )}
      >
        <span className="truncate" title={label}>{label}</span>
        {filterable && (
          <Filter aria-hidden="true" className={cn("w-3 h-3 shrink-0", active ? "text-accent" : "text-muted-foreground/45")} />
        )}
      </label>
      {filterable && onChange ? (
        options ? (
          <select
            id={`filter-${columnKey}`}
            data-testid={`filter-${columnKey}`}
            aria-label={`Filter ${label}`}
            title={value || `All ${label}`}
            disabled={disabled}
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            className={cn(
              "h-8 w-full min-w-0 px-1.5 text-[12px] bg-card text-foreground border rounded-sm outline-none focus:border-accent disabled:opacity-50",
              active ? "border-accent" : "border-input",
            )}
          >
            <option value="">All</option>
            {options.map((option) => (
              <option key={option} value={option}>{option}</option>
            ))}
          </select>
        ) : (
          <input
            id={`filter-${columnKey}`}
            data-testid={`filter-${columnKey}`}
            aria-label={`Filter ${label}`}
            type="search"
            value={value ?? ""}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            title={title ?? `Filter ${label}`}
            className={cn(
              "h-8 w-full px-2 text-[12px] bg-card text-foreground border rounded-sm outline-none focus:border-accent focus:ring-2 focus:ring-accent/15",
              active ? "border-accent" : "border-input",
            )}
          />
        )
      ) : (
        <div className="h-8" aria-hidden="true" />
      )}
      <div
        role="separator"
        aria-orientation="vertical"
        aria-label={`Resize ${label} column`}
        data-testid={`resize-col-${columnKey}`}
        title={`Drag to resize ${label} (double-click to fit contents)`}
        onMouseDown={(e) => onStartResize(columnKey, e)}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onAutoFit?.(columnKey);
        }}
        className="group/resize absolute right-0 top-0 bottom-0 z-30 w-2 cursor-col-resize select-none flex items-stretch justify-end"
      >
        <span className="w-[2px] h-full bg-transparent group-hover/resize:bg-accent/70 transition-colors" />
      </div>
    </th>
  );
}

export function UniformGridPagination({
  page,
  pages,
  onPrev,
  onNext,
  toolbarTestId,
  countText,
  isFetching,
  hasFilters,
  onClearFilters,
  hasCustomWidths,
  onResetWidths,
  exporting,
  exportDisabled,
  onExportExcel,
  exportTestId,
}: {
  page: number;
  pages: number;
  onPrev: () => void;
  onNext: () => void;
  toolbarTestId?: string;
  countText?: string;
  isFetching?: boolean;
  hasFilters?: boolean;
  onClearFilters?: () => void;
  hasCustomWidths?: boolean;
  onResetWidths?: () => void;
  exporting?: boolean;
  exportDisabled?: boolean;
  onExportExcel?: () => void;
  exportTestId?: string;
}) {
  return (
    <div
      data-testid={toolbarTestId}
      className="h-11 shrink-0 border-t border-border bg-card px-4 flex items-center justify-between gap-3"
    >
      <div className="flex items-center gap-3 min-w-0 font-mono text-[11px] text-muted-foreground">
        {onExportExcel && (
          <button
            type="button"
            data-testid={exportTestId}
            disabled={exporting || exportDisabled}
            onClick={onExportExcel}
            className="inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-sm border border-border bg-background px-2.5 font-sans text-xs font-medium text-foreground transition-colors hover:bg-muted disabled:cursor-not-allowed disabled:opacity-50"
          >
            <Download aria-hidden="true" className="h-3.5 w-3.5" />
            {exporting ? "Exporting…" : "Export to Excel"}
          </button>
        )}
        {countText && <span data-testid="text-result-count" className="truncate">{countText}</span>}
        {isFetching && <span aria-label="Updating results" className="h-1.5 w-1.5 shrink-0 rounded-full bg-accent animate-pulse" />}
        {hasFilters && onClearFilters && (
          <button
            type="button"
            data-testid="button-reset-filters"
            onClick={onClearFilters}
            className="shrink-0 text-accent hover:underline cursor-pointer"
          >
            Clear all filters
          </button>
        )}
        {hasCustomWidths && onResetWidths && (
          <button
            type="button"
            data-testid="button-reset-col-widths"
            onClick={onResetWidths}
            className="shrink-0 text-accent hover:underline cursor-pointer"
          >
            Reset column widths
          </button>
        )}
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <button
          type="button"
          data-testid="button-prev-page"
          disabled={page <= 1}
          onClick={onPrev}
          aria-label="Previous page"
          className="h-7 w-7 grid place-items-center rounded-sm border border-transparent hover:border-border hover:bg-muted disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <span data-testid="text-page-indicator" className="font-mono text-[11px] tabular-nums text-muted-foreground px-1">
          Page <strong className="text-foreground">{page}</strong> / {pages}
        </span>
        <button
          type="button"
          data-testid="button-next-page"
          disabled={page >= pages}
          onClick={onNext}
          aria-label="Next page"
          className="h-7 w-7 grid place-items-center rounded-sm border border-transparent hover:border-border hover:bg-muted disabled:opacity-35 disabled:pointer-events-none cursor-pointer"
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}
