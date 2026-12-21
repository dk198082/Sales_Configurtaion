import { useQuery } from "@tanstack/react-query";
import { listParts } from "@workspace/api-client-react";
import { HORIZON_LIBRARY_CLASSIFICATION } from "@/lib/quote-libraries";

export type LibraryCatalog = {
  partNumbers?: ReadonlySet<string>;
  ready?: boolean;
  error?: boolean;
  retry?: () => unknown;
};

/** Include every page so legacy manual/library lines can be classified safely. */
export function useLibraryCatalog(): LibraryCatalog {
  const query = useQuery({
    queryKey: ["quote-horizon-library-catalog"],
    staleTime: 60_000,
    queryFn: async ({ signal }) => {
      const numbers = new Set<string>();
      const pageSize = 100;
      let page = 1;
      while (true) {
        const result = await listParts({
          columnFilters: JSON.stringify({ salesClassification3: `=${HORIZON_LIBRARY_CLASSIFICATION}` }),
          page, pageSize,
        }, { signal });
        for (const part of result.items) numbers.add(part.itemNumber);
        if (page * pageSize >= result.total) break;
        page += 1;
      }
      return numbers;
    },
  });
  return { partNumbers: query.data, ready: !!query.data, error: query.isError, retry: query.refetch };
}
