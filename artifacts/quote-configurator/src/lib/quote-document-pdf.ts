import { createElement } from "react";
import { createRoot } from "react-dom/client";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import { QuoteDocument } from "@/components/quote-document";
import { OrderAgencySheetDocument } from "@/components/order-agency-sheet";
import { fetchPrimaryPartImages } from "@/lib/part-images";
import { fetchPartCommercialTexts } from "@/lib/part-commercial-text";
import type { QuoteDocumentDetails, QuoteDocumentModel } from "@/lib/quote-document";
import type { OrderAgencySheetModel } from "@/lib/order-agency-sheet";

function waitForFrames(): Promise<void> {
  return new Promise((resolve) => {
    window.requestAnimationFrame(() => {
      window.requestAnimationFrame(() => resolve());
    });
  });
}

async function waitForImages(root: HTMLElement): Promise<void> {
  const images = Array.from(root.querySelectorAll("img"));
  await Promise.all(
    images.map(
      (img) =>
        new Promise<void>((resolve) => {
          if (img.complete) {
            resolve();
            return;
          }
          // A picture still loading after this is left out of the PDF; thumbnails are cached on the
          // server, so this is only reached when SharePoint itself is down (was 4 s per picture).
          const timer = window.setTimeout(resolve, 15000);
          const done = () => {
            window.clearTimeout(timer);
            resolve();
          };
          img.addEventListener("load", done, { once: true });
          img.addEventListener("error", done, { once: true });
        }),
    ),
  );
}

function appendCanvasPages(
  pdf: jsPDF,
  canvas: HTMLCanvasElement,
  pageWidthMm: number,
  pageHeightMm: number,
  firstSection: boolean,
): boolean {
  const pxPerMm = canvas.width / pageWidthMm;
  const pageHeightPx = Math.max(1, Math.floor(pageHeightMm * pxPerMm));
  let offsetY = 0;
  let isFirstPage = firstSection;

  while (offsetY < canvas.height) {
    const sliceHeightPx = Math.min(pageHeightPx, canvas.height - offsetY);
    const pageCanvas = document.createElement("canvas");
    pageCanvas.width = canvas.width;
    pageCanvas.height = sliceHeightPx;
    const ctx = pageCanvas.getContext("2d");
    if (!ctx) break;
    ctx.fillStyle = "#ffffff";
    ctx.fillRect(0, 0, pageCanvas.width, pageCanvas.height);
    ctx.drawImage(
      canvas,
      0,
      offsetY,
      canvas.width,
      sliceHeightPx,
      0,
      0,
      canvas.width,
      sliceHeightPx,
    );

    if (!isFirstPage) pdf.addPage();
    isFirstPage = false;

    const sliceHeightMm = sliceHeightPx / pxPerMm;
    pdf.addImage(pageCanvas.toDataURL("image/png"), "PNG", 0, 0, pageWidthMm, sliceHeightMm, undefined, "FAST");
    offsetY += sliceHeightPx;
  }

  return isFirstPage;
}

export function proposalPdfBaseName(proposalNumber: string, revisionId: number, accepted = false): string {
  const clean = proposalNumber.trim().replace(/[\\/:*?"<>|\s]+/g, "-") || "Proposal";
  const rev = Number.isFinite(revisionId) && revisionId > 0 ? Math.floor(revisionId) : 1;
  return accepted ? `${clean}-Rev${rev}-ACCEPTED` : `${clean}-Rev${rev}`;
}

export function proposalPdfFileName(proposalNumber: string, revisionId: number, accepted = false): string {
  return `${proposalPdfBaseName(proposalNumber, revisionId, accepted)}.pdf`;
}

export function acceptedProposalPdfFileName(proposalNumber: string, revisionId: number): string {
  return proposalPdfFileName(proposalNumber, revisionId, true);
}

export function orderAgencySheetBaseName(proposalNumber: string, revisionId: number): string {
  const clean = proposalNumber.trim().replace(/[\\/:*?"<>|\s]+/g, "-") || "Proposal";
  const rev = Number.isFinite(revisionId) && revisionId > 0 ? Math.floor(revisionId) : 1;
  return `${clean}-Rev${rev}-Order-Agency-Sheet`;
}

export function orderAgencySheetPdfFileName(proposalNumber: string, revisionId: number): string {
  return `${orderAgencySheetBaseName(proposalNumber, revisionId)}.pdf`;
}

export async function generateProposalPdfFile({
  model,
  details,
  priceListLabel,
  fileName,
  accepted = false,
}: {
  model: QuoteDocumentModel;
  details: QuoteDocumentDetails;
  priceListLabel: string;
  fileName: string;
  accepted?: boolean;
}): Promise<File> {
  const allLines = [...model.sections.flatMap((s) => s.lines), ...model.optionalLines];
  const itemNumbers = allLines.map((line) => line.itemNumber);
  const includeImages = details.includeImages !== false;
  const includeCommercialText = details.includeCommercialText !== false;

  await Promise.all([
    includeImages ? fetchPrimaryPartImages(itemNumbers).catch(() => ({})) : Promise.resolve(),
    includeCommercialText ? fetchPartCommercialTexts(itemNumbers).catch(() => ({})) : Promise.resolve(),
  ]);

  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  host.style.background = "#ffffff";
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    root.render(createElement(QuoteDocument, { model, details, priceListLabel, accepted }));
    await waitForFrames();
    if (document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }
    await waitForImages(host);
    await waitForFrames();

    const sheet = host.querySelector<HTMLElement>(".qd-sheet");
    if (!sheet) {
      throw new Error("Could not render proposal document for PDF generation.");
    }
    // Remove screen shadow so the PDF edges stay clean white.
    sheet.style.boxShadow = "none";

    const paperSize = details.paperSize === "a4" ? "a4" : "letter";
    const pdf = new jsPDF({
      orientation: "portrait",
      unit: "mm",
      format: paperSize,
      compress: true,
    });
    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();

    const pageBreakSections = Array.from(sheet.querySelectorAll<HTMLElement>(".qd-page-break-section"));
    let firstSection = true;

    if (pageBreakSections.length > 0) {
      const prevDisplays = pageBreakSections.map((sec) => sec.style.display);
      pageBreakSections.forEach((sec) => { sec.style.display = "none"; });

      const mainCanvas = await html2canvas(sheet, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      });
      firstSection = appendCanvasPages(pdf, mainCanvas, pageWidthMm, pageHeightMm, firstSection);

      // Capture each dedicated page-break section (Commercial Text, Terms & Warranty, Bank Details, Letter of Credit)
      // starting cleanly on its own PDF page with matching margins.
      for (let idx = 0; idx < pageBreakSections.length; idx++) {
        const sec = pageBreakSections[idx]!;
        sec.style.display = prevDisplays[idx]!;

        const sectionHost = document.createElement("div");
        sectionHost.className = sheet.className;
        sectionHost.style.boxShadow = "none";
        sectionHost.style.minHeight = "auto";
        const clone = sec.cloneNode(true) as HTMLElement;
        clone.style.marginTop = "0";
        clone.style.paddingTop = "0";
        clone.style.borderTop = "none";
        sectionHost.appendChild(clone);
        host.appendChild(sectionHost);
        await waitForFrames();

        const sectionCanvas = await html2canvas(sectionHost, {
          scale: 2,
          useCORS: true,
          backgroundColor: "#ffffff",
          logging: false,
        });
        firstSection = appendCanvasPages(pdf, sectionCanvas, pageWidthMm, pageHeightMm, firstSection);
        sectionHost.remove();
      }
    } else {
      const canvas = await html2canvas(sheet, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      });
      appendCanvasPages(pdf, canvas, pageWidthMm, pageHeightMm, firstSection);
    }

    const blob = pdf.output("blob");
    return new File([blob], fileName, { type: "application/pdf" });
  } finally {
    root.unmount();
    host.remove();
  }
}

export async function generateOrderAgencySheetPdfFile({
  model,
  details,
  priceListLabel,
  proposalNumber,
  revisionNumber,
  salesGroup,
  salesGroupName,
  fileName,
}: {
  model: OrderAgencySheetModel;
  details: QuoteDocumentDetails;
  priceListLabel: string;
  proposalNumber: string;
  revisionNumber?: number;
  salesGroup: string;
  salesGroupName: string;
  fileName: string;
}): Promise<File> {
  const host = document.createElement("div");
  host.style.position = "fixed";
  host.style.left = "-10000px";
  host.style.top = "0";
  host.style.width = "1120px";
  host.style.pointerEvents = "none";
  host.style.zIndex = "-1";
  host.style.background = "#ffffff";
  document.body.appendChild(host);

  const root = createRoot(host);
  try {
    root.render(
      createElement(OrderAgencySheetDocument, {
        model,
        details,
        priceListLabel,
        displayProposalNumber: proposalNumber,
        revisionNumber,
        salesGroup,
        salesGroupName,
      }),
    );
    await waitForFrames();
    if (document.fonts?.ready) {
      await document.fonts.ready.catch(() => {});
    }
    await waitForFrames();

    const sheet = host.querySelector<HTMLElement>(".oas-sheet");
    if (!sheet) {
      throw new Error("Could not render Order Agency Sheet for PDF generation.");
    }
    sheet.style.boxShadow = "none";
    sheet.style.margin = "0";
    sheet.style.border = "none";

    const paperSize = details.paperSize === "a4" ? "a4" : "letter";
    const pdf = new jsPDF({
      orientation: "landscape",
      unit: "mm",
      format: paperSize,
      compress: true,
    });
    const pageWidthMm = pdf.internal.pageSize.getWidth();
    const pageHeightMm = pdf.internal.pageSize.getHeight();

    const canvas = await html2canvas(sheet, {
      scale: 2,
      useCORS: true,
      backgroundColor: "#ffffff",
      logging: false,
    });
    appendCanvasPages(pdf, canvas, pageWidthMm, pageHeightMm, true);

    const blob = pdf.output("blob");
    return new File([blob], fileName, { type: "application/pdf" });
  } finally {
    root.unmount();
    host.remove();
  }
}
