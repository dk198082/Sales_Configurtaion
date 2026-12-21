import type { PartDetail } from "@workspace/api-client-react";
import { quoteItemKey, type QuoteItem } from "./quote-items";
import { isServiceItemNumber } from "./quote-services";
import type { QuoteReviewLayout } from "./quote-review-layout";

export type SetQuoteConfiguration = (item: QuoteItem, part: PartDetail, code: string) => boolean;

/** Replace only configuration fields; never add, merge, move or reassign a quote line. */
export function setQuoteItemConfiguration(items: QuoteItem[], item: QuoteItem, part: PartDetail, code: string) {
  const key = quoteItemKey(item);
  const index = items.findIndex((line) => quoteItemKey(line) === key);
  if (index < 0) throw new Error("This quote line could not be found.");
  const current = items[index];
  if (isServiceItemNumber(current.itemNumber) || current.source?.kind === "service") {
    throw new Error("Service lines do not have catalog configurations.");
  }
  if (current.itemNumber !== part.itemNumber) throw new Error("This configuration belongs to a different part.");
  const configuration = part.configurations.find((entry) => entry.code === code);
  if (!configuration) throw new Error("This configuration is no longer available. Reload the part and try again.");
  if (current.configurationCode === code) return { items, oldKey: key, newKey: key };
  const next = [...items];
  next[index] = {
    ...current,
    lineId: current.lineId ?? crypto.randomUUID(),
    configurationCode: configuration.code,
    configurationName: configuration.name,
    prices: { ...configuration.prices },
  };
  return { items: next, oldKey: key, newKey: quoteItemKey(next[index]) };
}

export function configurationReviewLayout(layout: QuoteReviewLayout | null, oldKey: string, newKey: string) {
  if (!layout || oldKey === newKey) return layout;
  return layout.map((group) => ({ ...group, lineIds: group.lineIds.map((id) => id === oldKey ? newKey : id) }));
}
