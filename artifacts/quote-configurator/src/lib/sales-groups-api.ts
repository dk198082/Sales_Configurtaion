export type SalesGroupCommissionRow = {
  salesgroup: string;
  salesgroupname: string;
  commissiongroup: string;
  commissiongroupname: string;
  discount: number;
};

export type SalesGroupsResponse = {
  items: SalesGroupCommissionRow[];
  total: number;
  page: number;
  pageSize: number;
};

export type SalesGroupFilters = {
  salesGroups: string[];
  commissionGroups: string[];
  commissionGroupNames: string[];
};

export const SALES_GROUPS_QUERY_KEY = ["sales-groups"] as const;

function apiBase(): string {
  return `${(import.meta.env.BASE_URL ?? "/").replace(/\/$/, "")}/api/sales-groups`;
}

async function readJson<T>(res: Response, fallback: string): Promise<T> {
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    throw new Error(
      (body && typeof body === "object" && "error" in body && typeof body.error === "string" && body.error) || fallback,
    );
  }
  return res.json() as Promise<T>;
}

export async function listSalesGroups(params: {
  page: number;
  pageSize: number;
  search?: string;
  columnFilters?: string;
}): Promise<SalesGroupsResponse> {
  const qs = new URLSearchParams({
    page: String(params.page),
    pageSize: String(params.pageSize),
  });
  if (params.search?.trim()) qs.set("search", params.search.trim());
  if (params.columnFilters) qs.set("columnFilters", params.columnFilters);
  return readJson(await fetch(`${apiBase()}?${qs.toString()}`), "Could not load Sales Group details.");
}

export async function getSalesGroupFilters(): Promise<SalesGroupFilters> {
  return readJson(await fetch(`${apiBase()}/filters`), "Could not load Sales Group filters.");
}

export async function getSalesGroupsByCode(
  salesGroup: string,
): Promise<{ salesGroup: string; items: SalesGroupCommissionRow[] }> {
  const trimmed = salesGroup.trim();
  if (!trimmed) return { salesGroup: "", items: [] };
  const qs = new URLSearchParams({ salesGroup: trimmed });
  return readJson(
    await fetch(`${apiBase()}/by-sales-group?${qs.toString()}`),
    "Could not load Sales Group commission rates.",
  );
}
