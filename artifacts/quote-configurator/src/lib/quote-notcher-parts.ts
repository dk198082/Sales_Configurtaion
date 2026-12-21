import { listParts, type PartSummary } from "@workspace/api-client-react";
import { machinePartFilters } from "./machine-classifications";
import { isNotcherFamily, PLAS_IMPAC } from "./plas-impac";

/** One catalog-ordered list containing both Notcher families, never impact testers. */
export async function listNotcherParts(signal?: AbortSignal): Promise<PartSummary[]> {
  const parts: PartSummary[] = [];
  let page = 1;
  while (true) {
    const result = await listParts({
      columnFilters: JSON.stringify(machinePartFilters(PLAS_IMPAC)), page, pageSize: 200,
    }, { signal });
    parts.push(...result.items);
    if (parts.length >= result.total) break;
    if (!result.items.length) throw new Error("Could not load all Notcher parts. Please retry.");
    page++;
  }
  return parts.filter((part) => part.salesClassification1 === PLAS_IMPAC &&
    part.salesClassification2 === "Machine" && isNotcherFamily(part.salesClassification3));
}
