import type { QuoteItem, QuoteSystemContext } from "./quote-items";

export const SERVICE_OPTIONS = [
  {
    itemNumber: "SRVTO-Comm_Calib",
    title: "Commissioning and Calibration by Field Technician",
    salesNotes: "TO Field Service Tech to add minor accessories, connect hoses & internal cabling, fill with oil, confirm installation & calibrate to req’d standards (Force/Displacement, Alignment, Rates etc). If Installation req’d must add SRVTO-Install to quote.",
  },
  {
    itemNumber: "SRVTO-Install",
    title: "Installation by Field Technician",
    salesNotes: "TO Field Service Tech to oversee removal of equipment from crates & assembly of machine in final location. Outside rigging costs are not included in this item. If Calibration req’d must add SRVTO-Comm_Calib. If add’l rigging support req’d must add Fee-Rigging.",
  },
  {
    itemNumber: "SRVTO-Automation",
    title: "System Integration & Check-Out of Automated System",
    salesNotes: "This is to cover Engineering/System’s time, does not include TO Field Service Technician for any activities. Calibration work is to be added as SRVTO-Comm_Calib.",
  },
  {
    itemNumber: "Fee-Calib",
    title: "Calibration at Factory",
    salesNotes: "Calibration at Tinius Olsen Factory of instruments prior to shipment. Need Standard (ASTM/ISO), unit (lbs, N, in, mm) and mode (Tension/Compression). If not 602 or VMC system-based component, must use on-site Calibration = SRVTO-Comm_Calib. Charge per item to be calibrated.",
  },
  {
    itemNumber: "Fee-Train",
    title: "Training by Salesperson",
    salesNotes: "This covers onsite training to be provided by Regional Sales Manager. Lump sum amount to be charged.",
  },
  {
    itemNumber: "Fee-Rigging",
    title: "Rigging Charges",
    salesNotes: "For outside contracting of Rigging company for assembly/build of machine at customer’s facility. Quote must be provided.",
  },
] as const;

export type ServiceOption = typeof SERVICE_OPTIONS[number];
export type ServiceCurrency = "USD" | "GBP";

export const isServiceItemNumber = (value: string) => SERVICE_OPTIONS.some((option) => option.itemNumber === value);

export function createServiceQuoteItem(option: ServiceOption, system?: QuoteSystemContext): QuoteItem {
  return {
    itemNumber: option.itemNumber, description: option.title, configurationCode: null, configurationName: null, quantity: 1,
    prices: { unitedStates: 0, southAmerica: 0, europeAsia: 0, europeAsiaCurrency: "USD", china: 0 },
    source: { kind: "service", ...(system ? { system } : {}) },
  };
}

export function parseServicePrice(text: string): number {
  const value = text.trim();
  if (!/^(?:\d+(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) {
    throw new Error("Enter zero or a positive price with up to two decimal places.");
  }
  const amount = Number(value);
  if (!Number.isFinite(amount) || !Number.isSafeInteger(Math.round(amount * 100))) {
    throw new Error("The price is too large. Enter a smaller amount.");
  }
  return amount;
}
