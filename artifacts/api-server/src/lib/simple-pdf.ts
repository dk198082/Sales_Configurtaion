/**
 * A small PDF writer for server-made documents (the ETO Request summary attached to proposals).
 * No packages: Letter pages, the standard Helvetica fonts (regular and bold), text, filled rectangles and
 * lines, word wrapping and page breaks. Text uses the Windows-1252 character set of the standard PDF fonts;
 * a character outside it is written as "?".
 */

/** Helvetica / Helvetica-Bold widths (1/1000 em) for Windows-1252 codes 32–255. */
const WIDTHS: { regular: number[]; bold: number[] } = {
  regular: [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,556,556,333,500,278,556,500,722,500,500,500,334,260,334,584,761,556,0,222,556,333,1000,556,556,333,1000,667,333,1000,0,611,0,0,222,222,333,333,350,556,1000,333,1000,500,333,944,0,500,667,278,333,556,556,556,556,260,556,333,737,370,556,584,333,737,333,400,584,333,333,333,556,537,278,333,333,365,556,834,834,834,611,667,667,667,667,667,667,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,500,556,556,556,556,278,278,278,278,556,556,556,556,556,556,556,584,611,556,556,556,556,500,556,500],
  bold: [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,611,611,389,556,333,611,556,778,556,556,500,389,280,389,584,761,556,0,278,556,500,1000,556,556,333,1000,667,333,1000,0,611,0,0,278,278,500,500,350,556,1000,333,1000,556,333,944,0,500,667,278,333,556,556,556,556,280,556,333,737,370,556,584,333,737,333,400,584,333,333,333,611,556,278,333,333,365,556,834,834,834,611,722,722,722,722,722,722,1000,722,667,667,667,667,278,278,278,278,722,722,778,778,778,778,778,584,778,722,722,722,722,667,667,611,556,556,556,556,556,556,889,556,556,556,556,556,278,278,278,278,611,611,611,611,611,611,611,584,611,611,611,611,611,556,611,556],
};

/** Unicode characters that Windows-1252 places at 128–159. */
const CP1252_EXTRA: Record<number, number> = {
  0x20ac: 128, 0x201a: 130, 0x192: 131, 0x201e: 132, 0x2026: 133, 0x2020: 134, 0x2021: 135, 0x2c6: 136,
  0x2030: 137, 0x160: 138, 0x2039: 139, 0x152: 140, 0x17d: 142, 0x2018: 145, 0x2019: 146, 0x201c: 147,
  0x201d: 148, 0x2022: 149, 0x2013: 150, 0x2014: 151, 0x2dc: 152, 0x2122: 153, 0x161: 154, 0x203a: 155,
  0x153: 156, 0x17e: 158, 0x178: 159,
};

export type PdfFont = "regular" | "bold";
export type Rgb = [number, number, number];

/** Text as Windows-1252 codes (unknown characters become "?"; tabs become spaces). */
export function toCodes(text: string): number[] {
  const out: number[] = [];
  for (const ch of text.normalize("NFC").replace(/\t/g, " ")) {
    const cp = ch.codePointAt(0)!;
    if (cp >= 32 && cp <= 126) out.push(cp);
    else if (cp >= 160 && cp <= 255) out.push(cp);
    else if (CP1252_EXTRA[cp]) out.push(CP1252_EXTRA[cp]!);
    else if (cp === 0x2212) out.push(45);
    else if (cp >= 0x2000 && cp <= 0x200b) out.push(32);
    else out.push(63);
  }
  return out;
}

export function textWidth(text: string, font: PdfFont, size: number): number {
  const w = WIDTHS[font];
  return toCodes(text).reduce((sum, c) => sum + (w[c - 32] || 556), 0) * size / 1000;
}

/** Breaks text into lines no wider than `width` (explicit line breaks kept; long words split). */
export function wrapText(text: string, font: PdfFont, size: number, width: number): string[] {
  const lines: string[] = [];
  for (const para of text.replace(/\r\n?/g, "\n").split("\n")) {
    const words = para.split(/ +/).filter((w, i, a) => w !== "" || a.length === 1);
    let line = "";
    for (let word of words) {
      while (textWidth(word, font, size) > width && word.length > 1) {
        // A word wider than the line: split it.
        let cut = word.length - 1;
        while (cut > 1 && textWidth(word.slice(0, cut), font, size) > width) cut--;
        // Prefer breaking after a hyphen or slash inside the part that fits.
        const soft = Math.max(word.lastIndexOf("-", cut - 1), word.lastIndexOf("/", cut - 1));
        if (soft > 0) cut = soft + 1;
        if (line) { lines.push(line); line = ""; }
        lines.push(word.slice(0, cut));
        word = word.slice(cut);
      }
      const next = line ? `${line} ${word}` : word;
      if (textWidth(next, font, size) <= width) line = next;
      else { if (line) lines.push(line); line = word; }
    }
    lines.push(line);
  }
  return lines;
}

function pdfString(text: string): string {
  let s = "(";
  for (const c of toCodes(text)) {
    if (c === 40 || c === 41 || c === 92) s += `\\${String.fromCharCode(c)}`;
    else if (c < 32 || c > 126) s += `\\${c.toString(8).padStart(3, "0")}`;
    else s += String.fromCharCode(c);
  }
  return `${s})`;
}

const num = (n: number) => (Math.round(n * 100) / 100).toString();
const color = (c: Rgb) => c.map((v) => num(v / 255)).join(" ");

/** Letter page, points; y counts from the TOP of the page (converted when written). */
export class PdfDocument {
  readonly width = 612;
  readonly height = 792;
  private pages: string[][] = [];
  private current: string[] = [];
  private footer: ((page: number, pages: number) => { text: string; x: number; align?: "left" | "right" | "center" }[]) | null = null;

  constructor(private readonly title: string) {
    this.addPage();
  }

  addPage(): void {
    this.current = [];
    this.pages.push(this.current);
  }

  get pageCount(): number {
    return this.pages.length;
  }

  /** Footer pieces drawn on every page when the document is written (page numbers known then). */
  setFooter(fn: (page: number, pages: number) => { text: string; x: number; align?: "left" | "right" | "center" }[]): void {
    this.footer = fn;
  }

  rect(x: number, y: number, w: number, h: number, fill: Rgb): void {
    this.current.push(`${color(fill)} rg ${num(x)} ${num(this.height - y - h)} ${num(w)} ${num(h)} re f`);
  }

  line(x1: number, y1: number, x2: number, y2: number, stroke: Rgb, width = 0.5): void {
    this.current.push(`${color(stroke)} RG ${num(width)} w ${num(x1)} ${num(this.height - y1)} m ${num(x2)} ${num(this.height - y2)} l S`);
  }

  /** One line of text; y is the baseline. */
  text(text: string, x: number, y: number, opts: { font?: PdfFont; size?: number; color?: Rgb; align?: "left" | "right" | "center" } = {}): void {
    const font = opts.font ?? "regular";
    const size = opts.size ?? 10;
    const w = textWidth(text, font, size);
    const left = opts.align === "right" ? x - w : opts.align === "center" ? x - w / 2 : x;
    this.current.push(`BT /${font === "bold" ? "F2" : "F1"} ${num(size)} Tf ${color(opts.color ?? [17, 29, 24])} rg ${num(left)} ${num(this.height - y)} Td ${pdfString(text)} Tj ET`);
  }

  /** The finished file. */
  toBuffer(): Buffer {
    const total = this.pages.length;
    if (this.footer) {
      this.pages.forEach((ops, i) => {
        const saved = this.current;
        this.current = ops;
        for (const f of this.footer!(i + 1, total)) this.text(f.text, f.x, this.height - 28, { size: 7.5, color: [96, 110, 104], align: f.align });
        this.current = saved;
      });
    }
    const objects: string[] = [];
    const add = (body: string) => { objects.push(body); return objects.length; };
    const catalog = add("");
    const pagesObj = add("");
    const f1 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const f2 = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const kids: number[] = [];
    for (const ops of this.pages) {
      const content = ops.join("\n");
      const stream = add(`<< /Length ${Buffer.byteLength(content, "latin1")} >>\nstream\n${content}\nendstream`);
      kids.push(add(`<< /Type /Page /Parent ${pagesObj} 0 R /MediaBox [0 0 ${this.width} ${this.height}] /Resources << /Font << /F1 ${f1} 0 R /F2 ${f2} 0 R >> >> /Contents ${stream} 0 R >>`));
    }
    objects[catalog - 1] = `<< /Type /Catalog /Pages ${pagesObj} 0 R >>`;
    objects[pagesObj - 1] = `<< /Type /Pages /Kids [${kids.map((k) => `${k} 0 R`).join(" ")}] /Count ${kids.length} >>`;
    const info = add(`<< /Title ${pdfString(this.title)} /Producer (Sales Configurator) >>`);
    let out = "%PDF-1.4\n%\xe2\xe3\xcf\xd3\n";
    const offsets: number[] = [];
    objects.forEach((body, i) => {
      offsets.push(Buffer.byteLength(out, "latin1"));
      out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    });
    const xref = Buffer.byteLength(out, "latin1");
    out += `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`;
    for (const o of offsets) out += `${String(o).padStart(10, "0")} 00000 n \n`;
    out += `trailer\n<< /Size ${objects.length + 1} /Root ${catalog} 0 R /Info ${info} 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
    return Buffer.from(out, "latin1");
  }
}
