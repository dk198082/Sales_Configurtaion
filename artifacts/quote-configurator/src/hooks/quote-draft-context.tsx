import { createContext, useContext } from "react";
import type { useQuoteItems } from "./use-quote-items";
import type { PriceListId, QuoteItem } from "@/lib/quote-items";
import type { QuoteFlowState } from "@/lib/quote-flow";

type QuoteDraftState = {
  quote: ReturnType<typeof useQuoteItems>;
  priceListId: PriceListId | null;
  setPriceList?: (value: PriceListId) => boolean;
  openSource: (item: QuoteItem) => Promise<void>;
  flow: QuoteFlowState;
  setTemplateQuote: (checked: boolean) => void;
  switchSystem?: (number: number) => Promise<void>;
  addSystem?: () => void;
  deleteSystem?: (number: number) => boolean;
  systemSwitchingEnabled?: boolean;
  settingsBarEnabled?: boolean;
  quoteType?: string | null;
  classification?: string | null;
  classification3?: string | null;
};

const QuoteDraftContext = createContext<QuoteDraftState | null>(null);
export const QuoteDraftProvider = QuoteDraftContext.Provider;

export function useQuoteDraft() {
  const draft = useContext(QuoteDraftContext);
  if (!draft) throw new Error("Quote draft must be read within the quote flow");
  return draft;
}
