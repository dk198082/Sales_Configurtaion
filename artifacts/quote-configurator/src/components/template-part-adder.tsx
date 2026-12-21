import { useEffect, useMemo, useState } from "react";
import { SoftwarePackagePartSearch as CatalogPartSearch } from "@/components/software-package-part-search";
import type { TemplateCatalogPart, TemplateLineDraft } from "@/lib/template-line-editing";

export function TemplatePartAdder({ lines, onAdd }: {
  lines: TemplateLineDraft[];
  onAdd: (part: TemplateCatalogPart, quantity: number, systemNumber: number | null) => boolean;
}) {
  const systems = useMemo(() => [...new Set(lines.flatMap((line) => line.systemNumber === null ? [] : [line.systemNumber]))].sort((a, b) => a - b), [lines]);
  const next = Math.max(0, ...systems) + 1;
  const [destination, setDestination] = useState(systems[0]?.toString() ?? "standalone");
  useEffect(() => {
    if (destination !== "standalone" && !systems.includes(Number(destination)) && Number(destination) !== next) {
      setDestination(systems[0]?.toString() ?? "standalone");
    }
  }, [systems, next, destination]);

  return <section aria-label="Add catalog parts to template" className="mb-4 space-y-3 rounded-md border border-border bg-muted/20 p-3">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h3 className="text-sm font-semibold">Add parts to this template</h3>
        <p className="mt-1 text-xs text-muted-foreground">Search the full catalog, then choose a configuration and quantity. Use Save changes to apply your additions.</p>
      </div>
      <label className="flex flex-col gap-1 text-xs text-muted-foreground">Add to
        <select aria-label="Template destination System" data-testid="select-template-part-system" value={destination} onChange={(event) => setDestination(event.target.value)}
          className="h-8 rounded-sm border border-input bg-background px-2 text-sm text-foreground">
          <option value="standalone">Standalone</option>
          {systems.map((number) => <option key={number} value={String(number)}>System {number}</option>)}
          {next <= 100000 && <option value={String(next)}>New System (System {next})</option>}
        </select>
      </label>
    </div>
    <CatalogPartSearch testIdPrefix="template" onAdd={(part, quantity) => onAdd(part, quantity, destination === "standalone" ? null : Number(destination))} />
  </section>;
}
