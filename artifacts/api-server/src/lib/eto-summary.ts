/**
 * The ETO Request summary attached to a proposal: the same content and order as the ETO app's printed
 * summary in the Sales view (Final ETO Proposal, Request Details, ART Review Summary; Engineering and
 * Production outputs are not shown to Sales). Made as a PDF here, so it can be kept with the proposal and sent
 * to the F&O sales order with the other attachments.
 */
import { PdfDocument, wrapText, type Rgb } from "./simple-pdf";

/** The ETO request fields the summary uses (as the ETO app's read API returns them). */
export type EtoSummaryRequest = {
  id: number;
  etoNumber?: string | null;
  stage?: string | null;
  customerName?: string | null;
  quoteNumber?: string | null;
  quoteRevision?: string | number | null;
  distributor?: string | null;
  requestType?: string | null;
  machineType?: string | null;
  specimenDimensions?: string | null;
  expectedForceRange?: string | null;
  expectedForceUnit?: string | null;
  expectedDisplacement?: string | null;
  expectedDisplacementUnit?: string | null;
  materials?: string | null;
  resultsRequired?: string | null;
  relevantStandards?: string | null;
  budgetRange?: string | number | null;
  budgetCurrency?: string | null;
  acceptableLeadTime?: string | null;
  similarParts?: string | null;
  customDetails?: string | null;
  entity?: string | null;
  artReviewEnteredByName?: string | null;
  artReviewAcceptedDate?: string | null;
  dueDate?: string | null;
  submittedByName?: string | null;
};

export type EtoSummaryFinal = {
  marketPrice?: string | number | null;
  marketPriceCurrency?: string | null;
  marketLeadtime?: string | number | null;
  quoteDescription?: string | null;
  notes?: string | null;
};

export const ETO_STAGE_LABELS: Record<string, string> = {
  draft: "Draft",
  "art-review": "ART Review",
  "engineering-review": "Engineering Review",
  "production-review": "Production Review",
  "art-final-review": "ART Final Review",
  quoted: "Proposed",
  won: "Won",
  declined: "Declined",
  lost: "Lost",
  closed: "Lost",
  abandoned: "Abandoned",
};

/** File name of the summary attachment, e.g. "ETO Summary ETO-0042.pdf". */
export const etoSummaryFileName = (eto: { id: number; etoNumber?: string | null }) =>
  `ETO Summary ${eto.etoNumber?.trim() || `Draft ${eto.id}`}.pdf`;
export const isEtoSummaryFileName = (name: string) => /^ETO Summary .+\.pdf$/i.test(name);

/** ETO numbers used on the proposal's lines (ETO lines keep it in etoRequestNumber). */
export function etoNumbersOnLines(items: unknown[]): string[] {
  const out = new Set<string>();
  for (const it of items) {
    const n = String((it as { etoRequestNumber?: unknown })?.etoRequestNumber ?? "").trim();
    if (/^ETO-\d+$/i.test(n)) out.add(n.toUpperCase());
  }
  return [...out];
}

const value = (v: unknown) => (v === null || v === undefined || String(v).trim() === "" ? "N/A" : String(v).trim());

function money(amount: unknown, currency: string | null | undefined): string {
  const n = Number(String(amount ?? "").replace(/[^0-9.-]/g, ""));
  if (amount === null || amount === undefined || String(amount).trim() === "" || !Number.isFinite(n)) return "";
  try {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: (currency || "USD").toUpperCase() }).format(n);
  } catch {
    return `${n.toFixed(2)} ${currency ?? ""}`.trim();
  }
}

function measurement(v: string | null | undefined, unit: string | null | undefined): string {
  if (!v?.trim()) return "N/A";
  return /(?:k?N|lbs?|lbf|mm|in(?:ches)?)\s*$/i.test(v.trim()) ? v.trim() : `${v.trim()} ${unit ?? ""}`.trim();
}

function longDate(v: string | Date | null | undefined): string {
  if (!v) return "";
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? String(v) : d.toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
}

const GREEN: Rgb = [0, 41, 29];
const SAGE: Rgb = [226, 234, 229];
const STONE: Rgb = [242, 241, 236];
const INK: Rgb = [17, 29, 24];
const MUTED: Rgb = [96, 110, 104];
const RULE: Rgb = [214, 220, 216];

/** The summary as a PDF. */
export function buildEtoSummaryPdf(eto: EtoSummaryRequest, final: EtoSummaryFinal | null, printedAt = new Date()): Buffer {
  const title = eto.etoNumber?.trim() || `Draft #${eto.id}`;
  const doc = new PdfDocument(`ETO Request Summary — ${title}`);
  const L = 44;
  const R = doc.width - 44;
  const W = R - L;
  const BOTTOM = doc.height - 54;
  let y = 0;

  const ensure = (h: number) => {
    if (y + h > BOTTOM) { doc.addPage(); y = 48; }
  };

  // Letterhead
  doc.rect(0, 0, doc.width, 78, GREEN);
  doc.text("TINIUS OLSEN", L, 36, { font: "bold", size: 15, color: [255, 255, 255] });
  doc.text("Testing Machine Company", L, 52, { size: 8.5, color: [190, 214, 202] });
  doc.text("ETO REQUEST SUMMARY", R, 30, { font: "bold", size: 8, color: [190, 214, 202], align: "right" });
  doc.text(title, R, 50, { font: "bold", size: 17, color: [255, 255, 255], align: "right" });
  doc.text(ETO_STAGE_LABELS[eto.stage ?? ""] ?? value(eto.stage), R, 66, { size: 9, color: [190, 214, 202], align: "right" });
  y = 98;

  // Overview boxes: customer / submitted by / proposal number
  const proposal = eto.quoteNumber?.trim() ? `${eto.quoteNumber.trim()}${eto.quoteRevision ? ` Rev ${eto.quoteRevision}` : ""}` : "—";
  const boxes: { label: string; main: string; sub?: string; fill: Rgb }[] = [
    { label: "CUSTOMER", main: eto.customerName?.trim() || "—", fill: SAGE },
    { label: "SUBMITTED BY", main: eto.submittedByName?.trim() || "—", sub: "Tinius Olsen", fill: STONE },
    { label: "PROPOSAL NUMBER", main: proposal, fill: SAGE },
  ];
  const bw = (W - 16) / 3;
  const mainLines = boxes.map((b) => wrapText(b.main, "bold", 11, bw - 20).slice(0, 3));
  const bh = 34 + Math.max(...mainLines.map((l) => l.length)) * 13 + 10;
  boxes.forEach((b, i) => {
    const x = L + i * (bw + 8);
    doc.rect(x, y, bw, bh, b.fill);
    doc.text(b.label, x + 10, y + 16, { font: "bold", size: 7, color: MUTED });
    mainLines[i]!.forEach((ln, j) => doc.text(ln, x + 10, y + 32 + j * 13, { font: "bold", size: 11, color: INK }));
    if (b.sub) doc.text(b.sub, x + 10, y + 32 + mainLines[i]!.length * 13, { size: 8, color: MUTED });
  });
  y += bh + 10;
  for (const ln of wrapText(`System: ${value(eto.machineType)}   ·   Request Type: ${value(eto.requestType)}   ·   Distributor: ${value(eto.distributor)}`, "regular", 9, W)) {
    doc.text(ln, L, y + 9, { size: 9, color: INK });
    y += 13;
  }
  y += 8;

  let section = 0;
  const sectionBar = (name: string) => {
    ensure(48);
    section += 1;
    y += 8;
    doc.rect(L, y, W, 22, GREEN);
    doc.text(`SECTION ${section}`, L + 10, y + 14.5, { font: "bold", size: 7.5, color: [190, 214, 202] });
    doc.text(name, L + 70, y + 15, { font: "bold", size: 10.5, color: [255, 255, 255] });
    y += 32;
  };
  const block = (label: string, text: string) => {
    const lines = wrapText(text, "regular", 9.5, W - 20);
    ensure(30);
    doc.text(label.toUpperCase(), L, y + 8, { font: "bold", size: 7, color: MUTED });
    y += 14;
    for (const ln of lines) {
      ensure(13);
      doc.text(ln, L, y + 9, { size: 9.5, color: INK });
      y += 13;
    }
    y += 8;
  };
  /** Label/value cells, two per row; a full-width cell takes a row. */
  const fields = (rows: { label: string; value: string; full?: boolean }[]) => {
    const colW = (W - 16) / 2;
    let i = 0;
    while (i < rows.length) {
      const pair = rows[i]!.full ? [rows[i]!] : rows[i + 1] && !rows[i + 1]!.full ? [rows[i]!, rows[i + 1]!] : [rows[i]!];
      const width = pair.length === 1 && pair[0]!.full ? W : colW;
      const wrapped = pair.map((f) => wrapText(f.value, "regular", 9.5, width - 4));
      const h = 14 + Math.max(...wrapped.map((w) => w.length)) * 12.5 + 8;
      ensure(Math.min(h, 120));
      pair.forEach((f, j) => {
        const x = L + j * (colW + 16);
        doc.text(f.label.toUpperCase(), x, y + 8, { font: "bold", size: 7, color: MUTED });
        let ly = y + 21;
        for (const ln of wrapped[j]!) {
          if (ly > BOTTOM) { doc.addPage(); y = 48; ly = y + 13; }
          doc.text(ln, x, ly, { size: 9.5, color: INK });
          ly += 12.5;
        }
      });
      y += h;
      doc.line(L, y - 4, R, y - 4, RULE);
      i += pair.length;
    }
  };

  // Section 1: Final ETO Proposal
  sectionBar("Final ETO Proposal");
  block("ETO Description", final?.quoteDescription?.trim() || "Not recorded");
  if (final?.notes?.trim()) block("ETO Notes", final.notes);
  fields([
    { label: "Market Lead Time", value: final?.marketLeadtime ? `${final.marketLeadtime} weeks` : "Not recorded" },
    { label: "Final ETO Price", value: money(final?.marketPrice, final?.marketPriceCurrency) || "Not recorded" },
  ]);

  // Section 2: Request Details
  sectionBar("Request Details");
  fields([
    { label: "Customer Name", value: value(eto.customerName) },
    { label: "Proposal Number", value: proposal },
    { label: "Distributor", value: value(eto.distributor) },
    { label: "Request Type", value: value(eto.requestType) },
    { label: "System Type", value: value(eto.machineType) },
    { label: "Specimen Dimensions", value: value(eto.specimenDimensions) },
    { label: "Expected Force Range", value: measurement(eto.expectedForceRange, eto.expectedForceUnit) },
    { label: "Expected Displacement", value: measurement(eto.expectedDisplacement, eto.expectedDisplacementUnit) },
    { label: "Materials to be Tested", value: value(eto.materials) },
    { label: "Results Required", value: value(eto.resultsRequired) },
    { label: "Relevant Standard", value: value(eto.relevantStandards) },
    { label: "Customer Budget", value: money(eto.budgetRange, eto.budgetCurrency) || "N/A" },
    { label: "Customer Lead Time", value: value(eto.acceptableLeadTime) },
    { label: "Similar Parts / Machines", value: value(eto.similarParts) },
    { label: "Custom Requests", value: value(eto.customDetails), full: true },
  ]);

  // Section 3: ART Review Summary
  sectionBar("ART Review Summary");
  fields([
    { label: "Entity", value: value(eto.entity) },
    { label: "ART Review Completed By", value: eto.artReviewEnteredByName?.trim() || "Not recorded" },
    { label: "ART Review Accepted On", value: longDate(eto.artReviewAcceptedDate) || "Not set" },
    { label: "Overall Due Date", value: longDate(eto.dueDate) || "Not set" },
  ]);

  doc.setFooter((page, pages) => [
    { text: "tiniusolsen.com", x: L },
    { text: `ETO Request Summary — ${title}`, x: doc.width / 2, align: "center" },
    { text: `Printed ${longDate(printedAt)} · Page ${page} of ${pages}`, x: R, align: "right" },
  ]);
  return doc.toBuffer();
}
