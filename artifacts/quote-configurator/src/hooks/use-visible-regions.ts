import { REGIONS } from "@/lib/format";
import { useHiddenRegions } from "@/lib/auth-session";

/**
 * Product Database price columns this user sees. Set by the worker role in d365fo.vw_sales_users:
 * CNRM → China · USRM → United States and South America · UKRM / INRM → Europe / Asia ·
 * Admin, other roles or not in the view → all four.
 */
export function useVisibleRegions() {
  const hidden = useHiddenRegions();
  return hidden.length ? REGIONS.filter((r) => !hidden.includes(r.key)) : REGIONS;
}
