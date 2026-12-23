import { useRef, useState } from "react";
import { addQuoteItem, moveQuoteItem, parseQuoteItems, quoteItemKey, setQuoteItemQuantity, setQuoteItemServicePrice, setQuoteItemDiscount, setQuoteItemOptional, PRICE_LIST_REGION, type PriceListId, type QuoteItem } from "@/lib/quote-items";
import { effectiveUnitPrice, quoteDiscountError, type QuoteDiscount } from "@/lib/quote-discounts";
import { currencyFor, type RegionKey } from "@/lib/format";
import type { ServiceCurrency } from "@/lib/quote-services";
import { mergeTemplateIntoQuote } from "@/lib/quote-templates";
import { SYSTEM_STORAGE_KEY, compactQuoteSystems, quoteItemSystemNumber, quoteSystemNumbers, nextQuoteSystem, readQuoteSystemState, selectQuoteSystem, type QuoteSystemState } from "@/lib/quote-systems";
import { applyQuoteLinePolicy, isQuoteLinePolicy, readQuoteLinePolicy, serializeQuoteDraft, type QuoteLinePolicy, type PolicyFields } from "@/lib/quote-line-policy";
import { getReviewGroups, insertReviewLine, readReviewLayout, reorderReviewLine, resizeReviewSystem, syncReviewLayout, type QuoteReviewLayout } from "@/lib/quote-review-layout";
import type { SoftwarePackage } from "@workspace/api-client-react";
import type { QuoteSystemContext } from "@/lib/quote-items";
import {
  applyAgentPricingToPackageItems,
  buildSoftwarePackageItems,
  missingRecommendedSoftware,
  type SoftwarePackageLineAgentPricing,
} from "@/lib/quote-recommended-software";
import { classifyQuoteLibrary, isHorizonLibrary, libraryClassificationKnown } from "@/lib/quote-libraries";
import type { LibraryCatalog } from "./use-library-catalog";
import { configurationReviewLayout, setQuoteItemConfiguration } from "@/lib/quote-configurations";
import type { PartDetail } from "@workspace/api-client-react";

const KEY = "to-quote:items:v1";

export function useQuoteItems(priceListId: PriceListId | null = null, libraryCatalog: LibraryCatalog = {}) {
  const [initial] = useState(() => {
    try {
      const draft = window.localStorage.getItem(KEY);
      const items = parseQuoteItems(draft);
      const reviewLayout = readReviewLayout(draft, items);
      const linePolicy = readQuoteLinePolicy(draft);
      const stored = draft === null ? null : JSON.parse(draft);
      const raw = stored?.systems !== undefined ? JSON.stringify(stored.systems) : window.localStorage.getItem(SYSTEM_STORAGE_KEY);
      const systems = readQuoteSystemState(raw, items);
      const compacted = compactQuoteSystems(items, systems, reviewLayout);
      const unchanged = JSON.stringify(compacted) === JSON.stringify({ items, layout: reviewLayout, systems });
      return { items: compacted.items, linePolicy, reviewLayout: compacted.layout, systems: compacted.systems, systemsSaved: raw !== null && unchanged, error: null };
    }
    catch { return { items: [], linePolicy: null, reviewLayout: null, systems: { active: null, next: 1 } as QuoteSystemState, systemsSaved: false, error: "Saved quote or system information could not be read. Please reload or restore browser storage before adding items." }; }
  });
  const [items, setItems] = useState<QuoteItem[]>(initial.items);
  const itemsRef = useRef(items);
  const [reviewLayout, setReviewLayout] = useState<QuoteReviewLayout | null>(initial.reviewLayout);
  const layoutRef = useRef(reviewLayout);
  const [linePolicy, setLinePolicy] = useState<QuoteLinePolicy | null>(initial.linePolicy);
  const policyRef = useRef(linePolicy);
  const [error, setError] = useState<string | null>(initial.error);
  const [systems, setSystems] = useState(initial.systems);
  const systemsRef = useRef(systems);
  const systemsSaved = useRef(initial.systemsSaved);
  function saveSystems(next: QuoteSystemState) {
    return save(itemsRef.current, policyRef.current, layoutRef.current, next);
  }
  function ensureSystem() {
    try {
      return systemsRef.current.active !== null
        ? systemsSaved.current || saveSystems(systemsRef.current)
        : saveSystems(nextQuoteSystem(systemsRef.current));
    }
    catch { setError("Another system could not be started. Your quote has not changed."); return false; }
  }
  function save(next: QuoteItem[], policy = policyRef.current, layout = layoutRef.current, nextSystems = systemsRef.current) {
    if (initial.error) return false;
    try {
      next = next.map((item) => classifyQuoteLibrary(item, libraryCatalog.partNumbers));
      const synced = layout ? syncReviewLayout(next, layout) : null;
      next = synced?.items ?? next;
      layout = synced?.layout ?? layout;
      nextSystems = { ...nextSystems, numbers: quoteSystemNumbers(next, nextSystems.active, layout, nextSystems.numbers ?? systemsRef.current.numbers) };
      const serialized = serializeQuoteDraft(next, policy, layout, nextSystems);
      parseQuoteItems(serialized);
      if (layout) readReviewLayout(serialized, next);
      window.localStorage.setItem(KEY, serialized);
      itemsRef.current = next;
      layoutRef.current = layout;
      policyRef.current = policy;
      systemsRef.current = nextSystems;
      systemsSaved.current = true;
      setSystems(nextSystems);
      setItems(next);
      setReviewLayout(layout);
      setLinePolicy(policy);
      setError(null);
      return true;
    } catch {
      setError("Quote items could not be saved. Your existing items have not been changed. Please check browser storage and try again.");
      return false;
    }
  }
  function requireLibraryHistory() {
    if (libraryCatalog.ready === false && itemsRef.current.some((item) => !libraryClassificationKnown(item))) {
      throw new Error(libraryCatalog.error ? "Library history could not be loaded. Retry loading the library catalog." : "Library history is still loading. Please try again.");
    }
  }
  return {
    items: items.map((item) => classifyQuoteLibrary(item, libraryCatalog.partNumbers)),
    error, linePolicy, reviewLayout, activeSystemNumber: systems.active,
    libraryHistoryReady: libraryCatalog.ready !== false || items.every(libraryClassificationKnown),
    libraryCatalogError: libraryCatalog.error, retryLibraryCatalog: libraryCatalog.retry,
    systemNumbers: quoteSystemNumbers(items, systems.active, reviewLayout, systems.numbers),
    addSoftwarePackage: (
      pkg: SoftwarePackage,
      system: QuoteSystemContext | undefined,
      systemNumber: number | null,
      agentPricingByLineKey?: Record<string, SoftwarePackageLineAgentPricing>,
    ) => {
      try {
        if (!priceListId) throw new Error("Select a Price List first.");
        requireLibraryHistory();
        if (system?.quoteType === "new-system" && systemNumber !== systemsRef.current.active) throw new Error("The active System changed. Please reopen its software selection.");
        const recommended = buildSoftwarePackageItems(pkg, system, systemNumber)
          .map((item) => applyQuoteLinePolicy(item, policyRef.current, PRICE_LIST_REGION[priceListId]));
        const missing = applyAgentPricingToPackageItems(
          missingRecommendedSoftware(itemsRef.current, recommended),
          agentPricingByLineKey,
        );
        for (const item of missing) {
          const region = PRICE_LIST_REGION[priceListId];
          const problem = quoteDiscountError(item.discount, effectiveUnitPrice(item, region), currencyFor(region, item.prices));
          if (problem) throw new Error(`${item.itemNumber}: ${problem}`);
        }
        if (!missing.length) return true;
        return save(missing.reduce((next, item) => addQuoteItem(next, item), itemsRef.current));
      } catch (error) { setError(error instanceof Error ? error.message : "Recommended software could not be added."); return false; }
    },
    insertLine: (item: QuoteItem, beforeLineKey: string | null) => {
      try {
        if (!priceListId) throw new Error("Select a Price List first.");
        const prepared = applyQuoteLinePolicy(classifyQuoteLibrary(item, libraryCatalog.partNumbers), policyRef.current, PRICE_LIST_REGION[priceListId]);
        const next = insertReviewLine(itemsRef.current, layoutRef.current, prepared, beforeLineKey);
        return save(next.items, policyRef.current, next.layout);
      } catch (error) { setError(error instanceof Error ? error.message : "This line could not be inserted."); return false; }
    },
    reorderLine: (item: QuoteItem, targetGroupId: string, beforeItem: QuoteItem | null) => {
      try {
        const next = reorderReviewLine(itemsRef.current, layoutRef.current, item, targetGroupId, beforeItem);
        return save(next.items, policyRef.current, next.layout);
      } catch (error) { setError(error instanceof Error ? error.message : "This line could not be moved."); return false; }
    },
    resizeSystem: (groupId: string, edge: "start" | "end", boundary: number) => {
      try {
        const next = resizeReviewSystem(itemsRef.current, layoutRef.current, groupId, edge, boundary);
        return save(next.items, policyRef.current, next.layout);
      } catch (error) { setError(error instanceof Error ? error.message : "This System could not be resized."); return false; }
    },
    setLinePolicy: (policy: QuoteLinePolicy, fields: PolicyFields = { discount: true, optional: true }) => {
      try {
        if (!isQuoteLinePolicy(policy)) throw new Error("Choose valid Discount and Optional settings.");
        if (!priceListId) throw new Error("Select a Price List first.");
        if (fields.discount) requireLibraryHistory();
        const next = itemsRef.current.map((item) => applyQuoteLinePolicy(classifyQuoteLibrary(item, libraryCatalog.partNumbers), policy, PRICE_LIST_REGION[priceListId], fields));
        return save(next, policy);
      } catch (error) { setError(error instanceof Error ? error.message : "Line options could not be saved."); return false; }
    },
    ensureSystem,
    startAnotherSystem: () => {
      try { return saveSystems(nextQuoteSystem(systemsRef.current)); }
      catch (error) { setError(error instanceof Error ? error.message : "Could not start another system."); return false; }
    },
    activateSystem: (number: number) => {
      try {
        if (!quoteSystemNumbers(itemsRef.current, systemsRef.current.active, layoutRef.current, systemsRef.current.numbers).includes(number)) {
          throw new Error("This System is no longer available.");
        }
        return (systemsRef.current.active === number && systemsSaved.current) || saveSystems(selectQuoteSystem(systemsRef.current, number));
      } catch { setError("This system could not be selected. Your quote has not changed."); return false; }
    },
    deleteSystem: (number: number) => {
      try {
        const nextItems = itemsRef.current.filter((entry) => quoteItemSystemNumber(entry) !== number);
        const compacted = compactQuoteSystems(nextItems, systemsRef.current, layoutRef.current, number);
        return save(compacted.items, policyRef.current, compacted.layout, compacted.systems);
      } catch (error) { setError(error instanceof Error ? error.message : "This System could not be deleted."); return false; }
    },
    add: (item: QuoteItem) => {
      try {
        const context = item.source?.kind === "machine" ? item.source : item.source?.system;
        if (context?.quoteType === "new-system") {
          if (!ensureSystem()) return false;
          item = { ...item, systemNumber: item.systemNumber === undefined ? systemsRef.current.active! : item.systemNumber };
        }
        if (policyRef.current && !priceListId) throw new Error("Select a Price List first.");
        item = applyQuoteLinePolicy(classifyQuoteLibrary(item, libraryCatalog.partNumbers), policyRef.current, PRICE_LIST_REGION[priceListId ?? "us"]);
        return save(addQuoteItem(itemsRef.current, item));
      }
      catch (error) { setError(error instanceof Error ? error.message : "This item could not be added."); return false; }
    },
    addTemplate: (templateItems: QuoteItem[]) => {
      if (initial.error) return false;
      try {
        const prepared = templateItems.map((item) => applyQuoteLinePolicy(classifyQuoteLibrary(item, libraryCatalog.partNumbers), policyRef.current, PRICE_LIST_REGION[priceListId ?? "us"]));
        const merged = mergeTemplateIntoQuote(itemsRef.current, systemsRef.current, prepared);
        return save(merged.items, policyRef.current, layoutRef.current, merged.systems);
      } catch (error) { setError(error instanceof Error ? error.message : "This template could not be added."); return false; }
    },
    remove: (item: QuoteItem) => {
      const current = itemsRef.current;
      const next = current.filter((entry) => quoteItemKey(entry) !== quoteItemKey(item));
      if (next.length === current.length) return true;
      const number = quoteItemSystemNumber(current.find((entry) => quoteItemKey(entry) === quoteItemKey(item))!);
      if (number !== null && !next.some((entry) => quoteItemSystemNumber(entry) === number)) {
        const compacted = compactQuoteSystems(next, systemsRef.current, layoutRef.current, number);
        return save(compacted.items, policyRef.current, compacted.layout, compacted.systems);
      }
      return save(next);
    },
    move: (item: QuoteItem, direction: -1 | 1) => {
      if (layoutRef.current) {
        const group = getReviewGroups(itemsRef.current, layoutRef.current).find((group) =>
          group.items.some((entry) => quoteItemKey(entry) === quoteItemKey(item)));
        const index = group?.items.findIndex((entry) => quoteItemKey(entry) === quoteItemKey(item)) ?? -1;
        if (!group || index < 0 || !group.items[index + direction]) return true;
        const before = direction === -1 ? group.items[index - 1]! : group.items[index + 2] ?? null;
        try {
          const next = reorderReviewLine(itemsRef.current, layoutRef.current, item, group.id, before);
          return save(next.items, policyRef.current, next.layout);
        } catch { setError("This line could not be moved."); return false; }
      }
      const next = moveQuoteItem(items, item, direction);
      return next === items || save(next);
    },
    setConfiguration: (item: QuoteItem, part: PartDetail, code: string) => {
      try {
        const changed = setQuoteItemConfiguration(itemsRef.current, item, part, code);
        if (changed.items === itemsRef.current) return true;
        return save(changed.items, policyRef.current, configurationReviewLayout(layoutRef.current, changed.oldKey, changed.newKey));
      } catch (error) {
        setError(error instanceof Error ? error.message : "The configuration could not be updated.");
        return false;
      }
    },
    setQuantity: (item: QuoteItem, quantity: number) => {
      try { return save(setQuoteItemQuantity(items, item, quantity)); }
      catch (error) {
        setError(error instanceof Error ? error.message : "The quantity could not be updated.");
        return false;
      }
    },
    // Explicit line corrections are always permitted, including under global None or All Lines.
    setOptional: (item: QuoteItem, optional: boolean) => {
      try {
        const changed = setQuoteItemOptional(itemsRef.current, item, optional);
        if (changed === itemsRef.current) return true;
        if (!layoutRef.current) return save(changed);
        // Preserve custom order when the normal save upgrades legacy rows to stable IDs.
        const keys = new Map<string, string>();
        const identified = changed.map((line) => {
          if (line.lineId) return line;
          const lineId = crypto.randomUUID();
          keys.set(quoteItemKey(line), lineId);
          return { ...line, lineId };
        });
        const layout = layoutRef.current.map((group) => ({
          ...group, lineIds: group.lineIds.map((key) => keys.get(key) ?? key),
        }));
        return save(identified, policyRef.current, layout);
      }
      catch (error) {
        setError(error instanceof Error ? error.message : "Optional could not be updated.");
        return false;
      }
    },
    setPrice: (item: QuoteItem, region: RegionKey, price: number, europeAsiaCurrency?: ServiceCurrency) => {
      try { return save(setQuoteItemServicePrice(itemsRef.current, item, region, price, europeAsiaCurrency)); }
      catch (error) {
        setError(error instanceof Error ? error.message : "The price could not be updated.");
        return false;
      }
    },
    // Review permits explicit per-line corrections without changing quote-wide defaults.
    setReviewDiscount: (item: QuoteItem, region: RegionKey, discount: QuoteDiscount) => {
      try { return save(setQuoteItemDiscount(itemsRef.current, item, region, discount)); }
      catch (error) {
        setError(error instanceof Error ? error.message : "The discount could not be updated.");
        return false;
      }
    },
    setDiscount: (item: QuoteItem, region: RegionKey, discount: QuoteDiscount) => {
      try {
        const current = itemsRef.current.map((line) => classifyQuoteLibrary(line, libraryCatalog.partNumbers));
        const existing = current.find((line) => quoteItemKey(line) === quoteItemKey(item));
        if (policyRef.current && policyRef.current.discount.mode !== "line" && (!existing || (!isHorizonLibrary(existing) && !existing.packageDiscount))) throw new Error("Change quote-wide discounts in Step 04.");
        return save(setQuoteItemDiscount(current, item, region, discount));
      }
      catch (error) {
        setError(error instanceof Error ? error.message : "The discount could not be updated.");
        return false;
      }
    },
  };
}
