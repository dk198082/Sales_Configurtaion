import { createElement } from "react";
import { createRoot } from "react-dom/client";
import html2canvas from "html2canvas-pro";
import { jsPDF } from "jspdf";
import { QuoteDocument } from "@/components/quote-document";
import { fetchPrimaryPartImages } from "@/lib/part-images";
import { fetchPartCommercialTexts } from "@/lib/part-commercial-text";
import type { QuoteDocumentDetails, QuoteDocumentModel } from "@/lib/quote-document";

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

export function acceptedProposalPdfFileName(proposalNumber: string, revisionId: number): string {
  const clean = proposalNumber.trim().replace(/[\\/:*?"<>|\s]+/g, "-") || "Proposal";
  return `${clean}-Rev${revisionId}-ACCEPTED.pdf`;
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

    const commercialPage = sheet.querySelector<HTMLElement>(".qd-commercial-page");
    let firstSection = true;

    if (commercialPage) {
      const prevDisplay = commercialPage.style.display;
      commercialPage.style.display = "none";
      const mainCanvas = await html2canvas(sheet, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      });
      firstSection = appendCanvasPages(pdf, mainCanvas, pageWidthMm, pageHeightMm, firstSection);

      // Capture Commercial Text starting cleanly on its own PDF page with matching margins.
      commercialPage.style.display = prevDisplay;
      const commercialHost = document.createElement("div");
      commercialHost.className = sheet.className;
      commercialHost.style.boxShadow = "none";
      commercialHost.style.minHeight = "auto";
      const commercialClone = commercialPage.cloneNode(true) as HTMLElement;
      commercialClone.style.marginTop = "0";
      commercialClone.style.paddingTop = "0";
      commercialClone.style.borderTop = "none";
      commercialHost.appendChild(commercialClone);
      host.appendChild(commercialHost);
      await waitForFrames();

      const commercialCanvas = await html2canvas(commercialHost, {
        scale: 2,
        useCORS: true,
        backgroundColor: "#ffffff",
        logging: false,
      });
      appendCanvasPages(pdf, commercialCanvas, pageWidthMm, pageHeightMm, firstSection);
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
