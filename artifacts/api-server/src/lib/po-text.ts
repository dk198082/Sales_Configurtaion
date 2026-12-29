/**
 * Reads the text of a customer Purchase Order, whatever its format, without any program installed on the server
 * (Replit has no pdftotext; Azure does). Used by po-parser.ts to find the PO number and the Delivery Address.
 *
 *   PDF with text        → pdf.js (pdfjs-dist); pdftotext only as a second try when it is installed
 *   Scanned PDF          → each page (up to OCR_MAX_PAGES) drawn with pdf.js + @napi-rs/canvas, then OCR
 *   Picture (JPG, PNG, TIFF, BMP, GIF, WEBP, HEIC where supported) → sharp clean-up, then OCR (tesseract.js, English)
 *   Word .docx, .docm, Excel .xlsx, .xlsm, PowerPoint .pptx, OpenDocument .odt/.ods → read from the file's own XML
 *   Text, CSV, e-mail (.eml), HTML, RTF, XML, JSON → as text (tags and RTF codes removed)
 *   Old Word .doc, Outlook .msg and anything else → the readable words found in the file
 *
 * The file type is taken from its first bytes, so a wrong or upper-case extension (".PDF") does not matter.
 */
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { inflateRawSync } from "node:zlib";

const execFileAsync = promisify(execFile);

const OCR_MAX_PAGES = 3;
const OCR_TIMEOUT_MS = 90_000;
const MIN_TEXT = 15;

export type PoFileKind = "pdf" | "image" | "zip" | "rtf" | "html" | "text" | "binary";

const enough = (text: string | null | undefined) => (text ?? "").replace(/\s+/g, "").length >= MIN_TEXT;

/** What the file is, from its first bytes (then its name and content type). */
export function detectPoFileKind(buffer: Buffer, fileName: string, contentType: string): PoFileKind {
  const head = buffer.subarray(0, 16);
  const ascii = head.toString("latin1");
  if (buffer.subarray(0, 1024).toString("latin1").includes("%PDF-")) return "pdf";
  if (head[0] === 0xff && head[1] === 0xd8) return "image"; // JPEG
  if (ascii.startsWith("\x89PNG")) return "image";
  if (ascii.startsWith("II*\0") || ascii.startsWith("MM\0*")) return "image"; // TIFF
  if (ascii.startsWith("GIF8") || ascii.startsWith("BM")) return "image";
  if (ascii.startsWith("RIFF") && buffer.subarray(8, 12).toString("latin1") === "WEBP") return "image";
  if (buffer.subarray(4, 12).toString("latin1").startsWith("ftyphei") || buffer.subarray(4, 12).toString("latin1").startsWith("ftypmif")) return "image";
  if (ascii.startsWith("PK\x03\x04")) return "zip";
  if (ascii.startsWith("{\\rtf")) return "rtf";
  const name = fileName.toLowerCase();
  const mime = contentType.toLowerCase();
  if (/\.(jpe?g|png|tiff?|bmp|gif|webp|heic|heif)$/.test(name) || mime.startsWith("image/")) return "image";
  const sample = buffer.subarray(0, 4096).toString("utf8");
  if (/<html|<body|<table|<div/i.test(sample) || /\.(html?)$/.test(name) || mime === "text/html") return "html";
  if (mime.startsWith("text/") || /\.(txt|csv|tsv|eml|xml|json|md)$/.test(name)) return "text";
  // Mostly printable → text.
  const printable = sample.replace(/[^\x09\x0a\x0d\x20-\x7e\u00a0-\uffff]/g, "").length;
  return sample.length > 0 && printable / sample.length > 0.95 ? "text" : "binary";
}

// ── ZIP based files (docx, xlsx, pptx, odt, ods) ───────────────────────────────────────────────────────────

/** The files inside a ZIP (central directory), each read when asked. Stored and deflated entries only. */
export function readZipEntries(buffer: Buffer): Map<string, () => Buffer> {
  const out = new Map<string, () => Buffer>();
  let eocd = -1;
  for (let i = buffer.length - 22; i >= Math.max(0, buffer.length - 66_000); i--) {
    if (buffer.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) return out;
  const count = buffer.readUInt16LE(eocd + 10);
  let p = buffer.readUInt32LE(eocd + 16);
  for (let n = 0; n < count && p + 46 <= buffer.length; n++) {
    if (buffer.readUInt32LE(p) !== 0x02014b50) break;
    const method = buffer.readUInt16LE(p + 10);
    const compressedSize = buffer.readUInt32LE(p + 20);
    const nameLength = buffer.readUInt16LE(p + 28);
    const extraLength = buffer.readUInt16LE(p + 30);
    const commentLength = buffer.readUInt16LE(p + 32);
    const localOffset = buffer.readUInt32LE(p + 42);
    const name = buffer.subarray(p + 46, p + 46 + nameLength).toString("utf8");
    out.set(name, () => {
      const localNameLength = buffer.readUInt16LE(localOffset + 26);
      const localExtraLength = buffer.readUInt16LE(localOffset + 28);
      const start = localOffset + 30 + localNameLength + localExtraLength;
      const data = buffer.subarray(start, start + compressedSize);
      if (method === 0) return data;
      if (method === 8) return inflateRawSync(data);
      throw new Error(`Unsupported ZIP compression ${method}`);
    });
    p += 46 + nameLength + extraLength + commentLength;
  }
  return out;
}

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, d: string) => String.fromCodePoint(Number(d)))
    .replace(/&#x([0-9a-f]+);/gi, (_m, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&amp;/g, "&");

/** Word / OpenDocument / PowerPoint XML → lines of text. */
function xmlToLines(xml: string): string {
  return decodeXml(
    xml
      .replace(/<w:tab\/>|<text:tab\/>|<a:tab\/>/g, "\t")
      .replace(/<w:br[^>]*\/>|<text:line-break\/>|<a:br[^>]*\/>/g, "\n")
      .replace(/<\/(w:p|text:p|text:h|a:p|w:tr|table:table-row)>/g, "\n")
      .replace(/<\/(w:tc|table:table-cell)>/g, "\t")
      .replace(/<[^>]+>/g, ""),
  ).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

function xlsxText(entries: Map<string, () => Buffer>): string {
  const shared: string[] = [];
  const sst = entries.get("xl/sharedStrings.xml");
  if (sst) {
    for (const si of sst().toString("utf8").match(/<si>[\s\S]*?<\/si>/g) ?? []) {
      shared.push(decodeXml((si.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
    }
  }
  const sheets = [...entries.keys()].filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/.test(k)).sort();
  const lines: string[] = [];
  for (const sheet of sheets) {
    const xml = entries.get(sheet)!().toString("utf8");
    for (const row of xml.match(/<row[^>]*>[\s\S]*?<\/row>/g) ?? []) {
      const cells: string[] = [];
      for (const c of row.match(/<c[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) ?? []) {
        const type = /\bt="([^"]+)"/.exec(c)?.[1];
        const v = /<v>([\s\S]*?)<\/v>/.exec(c)?.[1];
        if (type === "s" && v !== undefined) cells.push(shared[Number(v)] ?? "");
        else if (type === "inlineStr") cells.push(decodeXml((c.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? []).map((t) => t.replace(/<[^>]+>/g, "")).join("")));
        else if (v !== undefined) cells.push(decodeXml(v));
      }
      if (cells.some((x) => x.trim())) lines.push(cells.join("  "));
    }
  }
  return lines.join("\n");
}

export function zipDocumentText(buffer: Buffer): string | null {
  const entries = readZipEntries(buffer);
  if (!entries.size) return null;
  if (entries.has("word/document.xml")) {
    const parts = ["word/document.xml", ...[...entries.keys()].filter((k) => /^word\/(header|footer)\d*\.xml$/.test(k))];
    return parts.map((k) => xmlToLines(entries.get(k)!().toString("utf8"))).join("\n");
  }
  if (entries.has("xl/workbook.xml")) return xlsxText(entries);
  const slides = [...entries.keys()].filter((k) => /^ppt\/slides\/slide\d+\.xml$/.test(k));
  if (slides.length) return slides.sort().map((k) => xmlToLines(entries.get(k)!().toString("utf8"))).join("\n");
  if (entries.has("content.xml")) return xmlToLines(entries.get("content.xml")!().toString("utf8"));
  return null;
}

// ── Text-like files ───────────────────────────────────────────────────────────────────────────────────────

export function htmlToText(html: string): string {
  return decodeXml(
    html
      .replace(/<(script|style)[\s\S]*?<\/\1>/gi, "")
      .replace(/<br\s*\/?>/gi, "\n")
      .replace(/<\/(p|div|tr|li|h\d|table)>/gi, "\n")
      .replace(/<\/(td|th)>/gi, "\t")
      .replace(/<[^>]+>/g, "")
      .replace(/&nbsp;/g, " "),
  ).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
}

export function rtfToText(rtf: string): string {
  return rtf
    .replace(/\\par[d]?\b/g, "\n")
    .replace(/\\tab\b/g, "\t")
    .replace(/\\'([0-9a-f]{2})/gi, (_m, h: string) => String.fromCharCode(parseInt(h, 16)))
    .replace(/\\u(-?\d+)\??/g, (_m, d: string) => String.fromCharCode((Number(d) + 65536) % 65536))
    .replace(/\{\\\*[^{}]*\}/g, "")
    .replace(/\\[a-z]+-?\d* ?/gi, "")
    .replace(/[{}]/g, "")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** E-mail: the text parts, quoted-printable and base64 text decoded. */
export function emailToText(raw: string): string {
  if (!/^(from|to|subject|mime-version|content-type):/im.test(raw.slice(0, 2000))) return raw;
  const out: string[] = [];
  const header = raw.split(/\r?\n\r?\n/)[0] ?? "";
  const subject = /^subject:\s*(.*)$/im.exec(header)?.[1];
  if (subject) out.push(`Subject: ${subject}`);
  const boundary = /boundary="?([^";\r\n]+)"?/i.exec(raw)?.[1];
  const parts = boundary ? raw.split(`--${boundary}`) : [raw];
  for (const part of parts) {
    const [h = "", ...rest] = part.split(/\r?\n\r?\n/);
    let body = rest.join("\n\n");
    if (!body.trim()) continue;
    const type = /content-type:\s*([^;\r\n]+)/i.exec(h)?.[1]?.toLowerCase() ?? (boundary ? "" : "text/plain");
    if (type && !type.startsWith("text/")) continue;
    const enc = /content-transfer-encoding:\s*(\S+)/i.exec(h)?.[1]?.toLowerCase();
    if (enc === "base64") body = Buffer.from(body.replace(/\s+/g, ""), "base64").toString("utf8");
    if (enc === "quoted-printable") {
      body = body.replace(/=\r?\n/g, "").replace(/=([0-9A-F]{2})/gi, (_m, x: string) => String.fromCharCode(parseInt(x, 16)));
    }
    out.push(type === "text/html" ? htmlToText(body) : body);
  }
  return out.join("\n").trim();
}

/** Readable words (Latin-1 and UTF-16LE runs) from a binary file, e.g. old Word .doc or Outlook .msg. */
export function printableStrings(buffer: Buffer): string {
  const ascii = buffer.toString("latin1").match(/[\x20-\x7e\t]{4,}/g) ?? [];
  const utf16: string[] = [];
  for (let i = 0; i + 1 < buffer.length;) {
    let j = i;
    let s = "";
    while (j + 1 < buffer.length && buffer[j + 1] === 0 && buffer[j]! >= 0x20 && buffer[j]! < 0x7f) { s += String.fromCharCode(buffer[j]!); j += 2; }
    if (s.length >= 4) { utf16.push(s); i = j; } else i += 1;
  }
  return [...utf16, ...ascii].join("\n");
}

// ── PDF ───────────────────────────────────────────────────────────────────────────────────────────────────

type PdfJs = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
let pdfjsPromise: Promise<PdfJs> | null = null;
const loadPdfJs = () => (pdfjsPromise ??= import("pdfjs-dist/legacy/build/pdf.mjs"));

async function openPdf(buffer: Buffer) {
  const pdfjs = await loadPdfJs();
  return pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: false,
    disableFontFace: true,
    isEvalSupported: false,
    verbosity: 0,
  }).promise;
}

/** The text of a PDF, line by line (items on the same baseline joined), with pdf.js. */
export async function pdfText(buffer: Buffer): Promise<string> {
  const doc = await openPdf(buffer);
  try {
    const pages: string[] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const page = await doc.getPage(n);
      const content = await page.getTextContent();
      const rows = new Map<number, { x: number; s: string }[]>();
      for (const item of content.items as { str?: string; transform?: number[] }[]) {
        if (typeof item.str !== "string" || !item.transform) continue;
        const y = Math.round(item.transform[5]! / 3) * 3;
        const row = rows.get(y) ?? [];
        row.push({ x: item.transform[4]!, s: item.str });
        rows.set(y, row);
      }
      const lines = [...rows.entries()].sort((a, b) => b[0] - a[0])
        .map(([, row]) => row.sort((a, b) => a.x - b.x).map((r) => r.s).join(" ").replace(/\s+/g, " ").trim())
        .filter(Boolean);
      pages.push(lines.join("\n"));
      page.cleanup();
    }
    return pages.join("\n\n");
  } finally {
    await doc.destroy();
  }
}

/** pdftotext, when the server has it (Azure image, some Replit setups). */
async function pdftotext(buffer: Buffer): Promise<string | null> {
  const dir = await mkdtemp(join(tmpdir(), "po-parse-"));
  try {
    const pdfPath = join(dir, "po.pdf");
    await writeFile(pdfPath, buffer);
    const { stdout } = await execFileAsync("pdftotext", ["-layout", pdfPath, "-"], { maxBuffer: 10 * 1024 * 1024, timeout: 15_000 });
    return stdout;
  } catch {
    return null;
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

/** The first pages of a PDF as PNG pictures (for OCR of scanned PDFs). */
export async function pdfPagesAsPng(buffer: Buffer, maxPages = OCR_MAX_PAGES): Promise<Buffer[]> {
  const { createCanvas } = await import("@napi-rs/canvas");
  const doc = await openPdf(buffer);
  try {
    const out: Buffer[] = [];
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n++) {
      const page = await doc.getPage(n);
      const base = page.getViewport({ scale: 1 });
      // About 250 dpi, never wider than 2600 px.
      const scale = Math.min(250 / 72, 2600 / base.width);
      const viewport = page.getViewport({ scale });
      const canvas = createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
      const ctx = canvas.getContext("2d");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvas: canvas as never, canvasContext: ctx as never, viewport }).promise;
      out.push(canvas.toBuffer("image/png"));
      page.cleanup();
    }
    return out;
  } finally {
    await doc.destroy();
  }
}

// ── OCR ───────────────────────────────────────────────────────────────────────────────────────────────────

/** Grey, contrast-stretched, at least 1800 px wide, upright (EXIF): what OCR reads best. */
export async function prepareForOcr(image: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const pages: Buffer[] = [];
  const meta = await sharp(image, { pages: 1 }).metadata();
  const width = meta.width ?? 0;
  let pipeline = sharp(image, { pages: 1 }).rotate().flatten({ background: "#ffffff" }).greyscale().normalise();
  if (width && width < 1800) pipeline = pipeline.resize({ width: 1800 });
  pages.push(await pipeline.withMetadata({ density: 300 }).png().toBuffer());
  return pages[0]!;
}

/** English OCR of pictures with tesseract.js (language data from @tesseract.js-data/eng, no download). */
export async function ocrImages(images: Buffer[]): Promise<string> {
  if (!images.length) return "";
  const { createWorker } = await import("tesseract.js");
  const lang = (await import("@tesseract.js-data/eng")) as unknown as { default?: { langPath: string }; langPath?: string };
  const langPath = lang.default?.langPath ?? lang.langPath;
  const worker = await createWorker("eng", 1, {
    langPath,
    gzip: true,
    cacheMethod: "none",
    logger: () => {},
    errorHandler: () => {},
  });
  const timer = setTimeout(() => { void worker.terminate(); }, OCR_TIMEOUT_MS);
  try {
    const texts: string[] = [];
    for (const img of images) {
      const { data } = await worker.recognize(img);
      texts.push(data.text ?? "");
    }
    // OCR puts empty lines between most rows; close them up so an address block stays together.
    return texts.map((t) => t.replace(/[ \t]+$/gm, "").replace(/\n\s*\n/g, "\n").replace(/^[‘’'"`]+/gm, "")).join("\n\n");
  } finally {
    clearTimeout(timer);
    await worker.terminate().catch(() => {});
  }
}

// ── Entry point ───────────────────────────────────────────────────────────────────────────────────────────

export type PoTextResult = { text: string | null; method: string; kind: PoFileKind };

export async function extractPoText(buffer: Buffer, fileName: string, contentType: string): Promise<PoTextResult> {
  const kind = detectPoFileKind(buffer, fileName, contentType || "");
  const tries: string[] = [];
  const attempt = async (method: string, fn: () => Promise<string | null> | string | null): Promise<string | null> => {
    try {
      const t = await fn();
      tries.push(method);
      return t;
    } catch {
      tries.push(`${method} (failed)`);
      return null;
    }
  };

  if (kind === "pdf") {
    let text = await attempt("pdf.js", () => pdfText(buffer));
    if (enough(text)) return { text, method: "pdf.js", kind };
    const alt = await attempt("pdftotext", () => pdftotext(buffer));
    if (enough(alt)) return { text: alt, method: "pdftotext", kind };
    const ocr = await attempt("ocr", async () => ocrImages(await Promise.all((await pdfPagesAsPng(buffer)).map(prepareForOcr))));
    if (enough(ocr)) return { text: ocr, method: "ocr (scanned PDF)", kind };
    text = [text, alt, ocr].find((t) => (t ?? "").trim()) ?? null;
    return { text, method: tries.join(", "), kind };
  }
  if (kind === "image") {
    const ocr = await attempt("ocr", async () => ocrImages([await prepareForOcr(buffer)]));
    return { text: ocr, method: "ocr (picture)", kind };
  }
  if (kind === "zip") {
    const text = await attempt("zip", () => zipDocumentText(buffer));
    if (enough(text)) return { text, method: "document xml", kind };
    return { text: printableStrings(buffer), method: "readable words", kind };
  }
  if (kind === "rtf") return { text: rtfToText(buffer.toString("latin1")), method: "rtf", kind };
  if (kind === "html") return { text: htmlToText(buffer.toString("utf8")), method: "html", kind };
  if (kind === "text") {
    const raw = buffer.toString("utf8");
    const text = /\.eml$/i.test(fileName) || /^(from|received|return-path|mime-version):/im.test(raw.slice(0, 500)) ? emailToText(raw) : raw;
    return { text, method: "text", kind };
  }
  return { text: printableStrings(buffer), method: "readable words", kind };
}
