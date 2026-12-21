import type { TemplateSummary } from "@workspace/api-client-react";
import type { PriceListId } from "./quote-items";
import { REGIONS } from "./format";

export const TEMPLATE_PRICE_LISTS: { id: PriceListId; label: string }[] = [
  { id: "us", label: REGIONS[0].label }, { id: "sa", label: REGIONS[1].label },
  { id: "eu-asia", label: REGIONS[2].label }, { id: "cn", label: REGIONS[3].label },
];

export function templateMatchesPriceList(template: Pick<TemplateSummary, "scope" | "priceListIds">, priceListId: PriceListId) {
  return template.scope !== "system" || template.priceListIds.includes(priceListId);
}

export function templatePriceListLabels(ids: readonly PriceListId[]) {
  return TEMPLATE_PRICE_LISTS.filter((list) => ids.includes(list.id)).map((list) => list.label).join(", ");
}
