import { useQuery } from "@tanstack/react-query";
import { listParts, type PartSummary } from "@workspace/api-client-react";
import { machineClassification3Options, machinePartFilters, machineClassification3Choices } from "@/lib/machine-classifications";
import { HARDNESS_SUBCLASSES, HARDNESS_SYSTEM } from "@/lib/quote-hardness";

export function useMachineClassification3(classification: string | null, enabled: boolean) {
  return useQuery<string[]>({
    queryKey: ["quote-machine-classification3", classification],
    enabled: enabled && !!classification,
    staleTime: 60_000,
    select: (options) => classification === HARDNESS_SYSTEM ? options : machineClassification3Choices(options, classification!),
    queryFn: async ({ signal }) => {
      if (classification === HARDNESS_SYSTEM) return [...HARDNESS_SUBCLASSES];
      const parts: PartSummary[] = [];
      let page = 1;
      while (true) {
        const result = await listParts({
          columnFilters: JSON.stringify(machinePartFilters(classification!)),
          page, pageSize: 200,
        }, { signal });
        parts.push(...result.items);
        if (parts.length >= result.total) break;
        if (!result.items.length) throw new Error("Could not load all Machine classifications");
        page++;
      }
      return machineClassification3Options(parts, classification!);
    },
  });
}
