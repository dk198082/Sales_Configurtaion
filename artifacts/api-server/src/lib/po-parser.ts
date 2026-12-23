import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export type ProposalShippingSnapshot = {
  street1?: string | null;
  street2?: string | null;
  street3?: string | null;
  city?: string | null;
  state?: string | null;
  postalCode?: string | null;
  country?: string | null;
};

export type PoAddressCheckResult = {
  status: "match" | "mismatch" | "missing_proposal_address" | "unreadable";
  mismatchedFields: string[];
  matchedFields: string[];
  proposalAddressSummary: string;
  poAddressSummary: string | null;
  message: string;
};

export type PoParseResult = {
  readable: boolean;
  poNumber: string | null;
  poDeliveryAddress: string | null;
  addressCheck: PoAddressCheckResult;
  reason?: string;
};

const PO_STOP_WORDS = new Set([
  "DATE",
  "NUMBER",
  "NO",
  "PAGE",
  "TOTAL",
  "SHIP",
  "SHIPPING",
  "VENDOR",
  "BILL",
  "BILLING",
  "ORDER",
  "TERMS",
  "BUYER",
  "CUSTOMER",
  "PHONE",
  "EMAIL",
  "FAX",
  "QTY",
  "QUANTITY",
  "AMOUNT",
  "SUBTOTAL",
  "TAX",
  "USD",
  "GBP",
  "EUR",
  "CNY",
  "TO",
  "FROM",
  "ADDRESS",
  "DELIVERY",
]);

const STREET_ABBR: Record<string, string> = {
  street: "st",
  avenue: "ave",
  road: "rd",
  drive: "dr",
  boulevard: "blvd",
  lane: "ln",
  court: "ct",
  circle: "cir",
  parkway: "pkwy",
  highway: "hwy",
  place: "pl",
  terrace: "ter",
  suite: "ste",
  building: "bldg",
  north: "n",
  south: "s",
  east: "e",
  west: "w",
};

const US_STATE_ABBR: Record<string, string> = {
  alabama: "al", alaska: "ak", arizona: "az", arkansas: "ar", california: "ca",
  colorado: "co", connecticut: "ct", delaware: "de", florida: "fl", georgia: "ga",
  hawaii: "hi", idaho: "id", illinois: "il", indiana: "in", iowa: "ia",
  kansas: "ks", kentucky: "ky", louisiana: "la", maine: "me", maryland: "md",
  massachusetts: "ma", michigan: "mi", minnesota: "mn", mississippi: "ms", missouri: "mo",
  montana: "mt", nebraska: "ne", nevada: "nv", "new hampshire": "nh", "new jersey": "nj",
  "new mexico": "nm", "new york": "ny", "north carolina": "nc", "north dakota": "nd",
  ohio: "oh", oklahoma: "ok", oregon: "or", pennsylvania: "pa", "rhode island": "ri",
  "south carolina": "sc", "south dakota": "sd", tennessee: "tn", texas: "tx", utah: "ut",
  vermont: "vt", virginia: "va", washington: "wa", "west virginia": "wv",
  wisconsin: "wi", wyoming: "wy", "district of columbia": "dc",
};

function normalizeTokens(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!cleaned) return "";
  return cleaned
    .split(" ")
    .map((tok) => STREET_ABBR[tok] ?? tok)
    .join(" ");
}

function normalizePostal(input: string): string {
  const cleaned = input.toLowerCase().replace(/[^a-z0-9]/g, "");
  // For US 9-digit ZIPs (e.g. 190441234), compare base 5-digit ZIP as well
  return cleaned;
}

export function extractPoNumberFromText(text: string): string | null {
  const patterns: RegExp[] = [
    /(?:purchase\s*order\s*(?:no\.?|number|#|id)?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/._]{1,40})/gi,
    /(?:\bP\.?\s*O\.?\s*(?:no\.?|number|#|id))\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/._]{1,40})/gi,
    /(?:\bP\.?\s*O\.?\s*[:#])\s*([A-Z0-9][A-Z0-9\-/._]{1,40})/gi,
    /(?:customer\s*(?:p\.?\s*o\.?|po|ref(?:erence)?)\s*(?:no\.?|number|#)?)\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/._]{1,40})/gi,
    /(?:order\s*(?:no\.?|number|#))\s*[:#\-]?\s*([A-Z0-9][A-Z0-9\-/._]{1,40})/gi,
  ];

  for (const regex of patterns) {
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      const candidate = (match[1] ?? "").trim().replace(/[.,;:]+$/, "");
      if (!candidate || candidate.length < 2) continue;
      if (PO_STOP_WORDS.has(candidate.toUpperCase())) continue;
      // Require at least one digit so plain English words aren't mistaken for PO numbers
      if (!/\d/.test(candidate)) continue;
      return candidate;
    }
  }
  return null;
}

const SHIP_TO_HEADER_RE = /\b(ship\s*[- ]?to|deliver\s*to|delivery\s+address|shipping\s+address|consignee)\b\s*:?/i;
const SECTION_STOP_RE = /^\s*(?:item\b|line\b|qty\b|quantity\b|part\s*(?:no|#|number)|description\b|unit\s*price|extended\s*price|subtotal\b|total\b|payment\s*terms|f\.?o\.?b\.?\b|incoterms\b|special\s*instructions|notes\b)/i;

export function extractShipToAddressFromText(text: string): string | null {
  const lines = text.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i] ?? "";
    const headerMatch = SHIP_TO_HEADER_RE.exec(line);
    if (!headerMatch) continue;

    const colStart = headerMatch.index;
    const afterHeader = line.slice(colStart + headerMatch[0].length).trim();
    const collected: string[] = [];

    // If the address begins on the same line after "Ship To:", take up to the next wide column gap
    if (afterHeader) {
      const firstSegment = afterHeader.split(/\s{4,}/)[0]?.trim();
      if (firstSegment && !SECTION_STOP_RE.test(firstSegment)) {
        collected.push(firstSegment);
      }
    }

    const sliceStart = Math.max(0, colStart - 4);
    for (let j = i + 1; j < Math.min(lines.length, i + 9); j++) {
      const rawNext = lines[j] ?? "";
      if (!rawNext.trim()) {
        if (collected.length >= 2) break;
        continue;
      }

      // If Ship To was in a right-hand column, extract from that column onward
      let segment = colStart >= 18 ? rawNext.slice(sliceStart) : rawNext;
      // Trim trailing text from another column separated by 4+ spaces
      if (colStart < 18) {
        const parts = segment.trim().split(/\s{4,}/);
        segment = parts[0] ?? "";
      } else {
        segment = segment.trim().split(/\s{5,}/)[0] ?? "";
      }
      segment = segment.trim();
      if (!segment) {
        if (collected.length >= 2) break;
        continue;
      }
      if (SECTION_STOP_RE.test(segment)) break;
      if (/^(?:bill\s*[- ]?to|vendor|supplier|invoice\s*to)\b/i.test(segment)) break;
      collected.push(segment);
      if (collected.length >= 6) break;
    }

    if (collected.length > 0) {
      return collected.join(", ");
    }
  }
  return null;
}

export function formatProposalShippingSummary(shipping: ProposalShippingSnapshot): string {
  return [
    shipping.street1,
    shipping.street2,
    shipping.street3,
    shipping.city,
    shipping.state,
    shipping.postalCode,
    shipping.country,
  ]
    .map((v) => (v ?? "").trim())
    .filter(Boolean)
    .join(", ");
}

export function comparePoDeliveryAddress(
  fullPoText: string,
  poDeliveryAddress: string | null,
  shipping: ProposalShippingSnapshot,
): PoAddressCheckResult {
  const proposalSummary = formatProposalShippingSummary(shipping);
  const hasProposalAddress = Boolean(
    shipping.street1?.trim() || shipping.city?.trim() || shipping.postalCode?.trim(),
  );

  if (!hasProposalAddress) {
    return {
      status: "missing_proposal_address",
      mismatchedFields: ["Shipping Address"],
      matchedFields: [],
      proposalAddressSummary: "",
      poAddressSummary: poDeliveryAddress,
      message:
        "This proposal does not have a Shipping Address yet. Please review the Delivery Address on the attached PO and update the proposal's Shipping Address.",
    };
  }

  // Prefer checking the isolated Ship-To block when found; otherwise search the full PO text
  const targetRaw = poDeliveryAddress && poDeliveryAddress.length >= 10 ? poDeliveryAddress : fullPoText;
  const targetNorm = normalizeTokens(targetRaw);
  const targetAlnum = targetRaw.toLowerCase().replace(/[^a-z0-9]/g, "");

  if (!targetNorm) {
    return {
      status: "unreadable",
      mismatchedFields: [],
      matchedFields: [],
      proposalAddressSummary: proposalSummary,
      poAddressSummary: poDeliveryAddress,
      message: "Could not read a Delivery Address from the attached PO.",
    };
  }

  const matchedFields: string[] = [];
  const mismatchedFields: string[] = [];

  // 1. Postal Code check
  const propPostal = (shipping.postalCode ?? "").trim();
  if (propPostal) {
    const normPostal = normalizePostal(propPostal);
    const baseZip = /^\d{5}/.test(normPostal) ? normPostal.slice(0, 5) : normPostal;
    if (baseZip.length >= 3 && (targetAlnum.includes(normPostal) || targetAlnum.includes(baseZip))) {
      matchedFields.push("Postal Code");
    } else {
      mismatchedFields.push("Postal Code");
    }
  }

  // 2. City check
  const propCity = (shipping.city ?? "").trim();
  if (propCity) {
    const normCity = normalizeTokens(propCity);
    if (normCity && targetNorm.includes(normCity)) {
      matchedFields.push("City");
    } else {
      mismatchedFields.push("City");
    }
  }

  // 3. State / Province check
  const propState = (shipping.state ?? "").trim();
  if (propState) {
    const normState = normalizeTokens(propState);
    const stateAbbr = US_STATE_ABBR[normState] ?? normState;
    const stateFull = Object.entries(US_STATE_ABBR).find(([, abbr]) => abbr === normState)?.[0];
    const targetWords = new Set(targetNorm.split(" "));
    const matched =
      targetWords.has(normState) ||
      targetWords.has(stateAbbr) ||
      (stateFull ? targetNorm.includes(stateFull) : false);
    if (matched) {
      matchedFields.push("State/Province");
    } else {
      mismatchedFields.push("State/Province");
    }
  }

  // 4. Street 1 check (require house number + at least one meaningful street word)
  const propStreet = (shipping.street1 ?? "").trim();
  if (propStreet) {
    const normStreet = normalizeTokens(propStreet);
    const streetTokens = normStreet.split(" ").filter((t) => t.length >= 2 || /^\d+$/.test(t));
    if (streetTokens.length > 0) {
      const targetWords = new Set(targetNorm.split(" "));
      const matchedCount = streetTokens.filter(
        (tok) => targetWords.has(tok) || targetNorm.includes(tok),
      ).length;
      const ratio = matchedCount / streetTokens.length;
      // Require house number (if present) + >= 50% of street tokens
      const houseNum = streetTokens.find((t) => /^\d+$/.test(t));
      const houseMatches = !houseNum || targetWords.has(houseNum) || targetNorm.includes(houseNum);
      if (houseMatches && ratio >= 0.5) {
        matchedFields.push("Street");
      } else {
        mismatchedFields.push("Street");
      }
    }
  }

  if (mismatchedFields.length === 0 && matchedFields.length > 0) {
    return {
      status: "match",
      mismatchedFields: [],
      matchedFields,
      proposalAddressSummary: proposalSummary,
      poAddressSummary: poDeliveryAddress,
      message: "Proposal Shipping Address matches the Delivery Address on the attached PO.",
    };
  }

  return {
    status: "mismatch",
    mismatchedFields,
    matchedFields,
    proposalAddressSummary: proposalSummary,
    poAddressSummary: poDeliveryAddress,
    message: `The proposal's Shipping Address does not match the Delivery Address on the attached PO (${mismatchedFields.join(", ")}).`,
  };
}

export async function extractTextFromPoBuffer(
  buffer: Buffer,
  fileName: string,
  contentType: string,
): Promise<string | null> {
  const lowerName = fileName.toLowerCase();
  const lowerMime = (contentType || "").toLowerCase();

  if (lowerMime.startsWith("text/") || /\.(txt|csv|tsv|eml|xml|json)$/i.test(lowerName)) {
    return buffer.toString("utf8");
  }

  if (lowerMime === "application/pdf" || lowerName.endsWith(".pdf")) {
    const dir = await mkdtemp(join(tmpdir(), "po-parse-"));
    const pdfPath = join(dir, "po.pdf");
    try {
      await writeFile(pdfPath, buffer);
      const { stdout } = await execFileAsync("pdftotext", ["-layout", pdfPath, "-"], {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 15_000,
      });
      return stdout;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  if (
    lowerName.endsWith(".docx") ||
    lowerMime === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    const dir = await mkdtemp(join(tmpdir(), "po-docx-"));
    const docxPath = join(dir, "po.docx");
    try {
      await writeFile(docxPath, buffer);
      const pyScript = `
import sys, zipfile, xml.etree.ElementTree as ET
with zipfile.ZipFile(sys.argv[1]) as z:
    xml_data = z.read("word/document.xml")
root = ET.fromstring(xml_data)
ns = {"w": "http://schemas.openxmlformats.org/wordprocessingml/2006/main"}
lines = []
for p in root.findall(".//w:p", ns):
    texts = [t.text for t in p.findall(".//w:t", ns) if t.text]
    if texts:
        lines.append("".join(texts))
print("\\n".join(lines))
`;
      const { stdout } = await execFileAsync("python3", ["-c", pyScript, docxPath], {
        maxBuffer: 10 * 1024 * 1024,
        timeout: 15_000,
      });
      return stdout;
    } finally {
      await rm(dir, { recursive: true, force: true }).catch(() => {});
    }
  }

  return null;
}

export async function parsePoDocument(params: {
  buffer: Buffer;
  fileName: string;
  contentType: string;
  proposalShipping: ProposalShippingSnapshot;
}): Promise<PoParseResult> {
  const proposalSummary = formatProposalShippingSummary(params.proposalShipping);
  let extractedText: string | null = null;
  try {
    extractedText = await extractTextFromPoBuffer(params.buffer, params.fileName, params.contentType);
  } catch {
    extractedText = null;
  }

  if (!extractedText || extractedText.replace(/\s+/g, "").length < 15) {
    return {
      readable: false,
      poNumber: null,
      poDeliveryAddress: null,
      reason:
        "Could not extract selectable text from this file (it may be a scanned image or unsupported format). Please enter the PO number and verify the Shipping Address manually.",
      addressCheck: {
        status: "unreadable",
        mismatchedFields: [],
        matchedFields: [],
        proposalAddressSummary: proposalSummary,
        poAddressSummary: null,
        message: "Could not read text from the attached PO to verify the Delivery Address.",
      },
    };
  }

  const poNumber = extractPoNumberFromText(extractedText);
  const poDeliveryAddress = extractShipToAddressFromText(extractedText);
  const addressCheck = comparePoDeliveryAddress(
    extractedText,
    poDeliveryAddress,
    params.proposalShipping,
  );

  return {
    readable: true,
    poNumber,
    poDeliveryAddress,
    addressCheck,
  };
}
