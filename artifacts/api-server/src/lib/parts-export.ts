import ExcelJS from "exceljs";

type ExportPriceSet = {
  unitedStates: number | null;
  southAmerica: number | null;
  europeAsia: number | null;
  europeAsiaCurrency: string | null;
  china: number | null;
};

export type ExportPartRow = {
  itemNumber: string;
  description: string;
  salesClassification1: string | null;
  salesClassification2: string | null;
  salesClassification3: string | null;
  itemCategory: string | null;
  locationCount: number;
  gridPrices: ExportPriceSet | null;
  varyingPriceRegions: readonly string[];
};

const SYMBOLS: Record<string, string> = { USD: "$", GBP: "£", CNY: "¥" };

function formatRegionPrice(part: ExportPartRow, region: "unitedStates" | "southAmerica" | "europeAsia" | "china"): string {
  if (part.varyingPriceRegions.includes(region)) return "per config";
  const amount = part.gridPrices?.[region];
  if (amount == null) return "No price";
  const currency = region === "china" ? "CNY" : region === "europeAsia" ? (part.gridPrices?.europeAsiaCurrency ?? "USD") : "USD";
  const symbol = SYMBOLS[currency] ?? "";
  return `${symbol}${amount.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ${currency}`;
}

/** hiddenRegions: price columns the signed-in user may not see (worker role), left out of the file. */
export async function buildPartsExcelBuffer(rows: readonly ExportPartRow[], hiddenRegions: readonly string[] = []): Promise<Buffer> {
  const workbook = new ExcelJS.Workbook();
  workbook.creator = "Tinius Olsen Quote Configurator";
  workbook.created = new Date();

  const sheet = workbook.addWorksheet("Product Database", {
    views: [{ state: "frozen", ySplit: 1 }],
  });

  sheet.columns = [
    { header: "Item Number", key: "itemNumber", width: 18 },
    { header: "Description", key: "description", width: 52 },
    { header: "Sales Classification 1", key: "salesClassification1", width: 20 },
    { header: "Sales Classification 2", key: "salesClassification2", width: 20 },
    { header: "Sales Classification 3", key: "salesClassification3", width: 20 },
    { header: "Item Category", key: "itemCategory", width: 20 },
    { header: "Quote Configurator Locations", key: "locationCount", width: 16 },
    { header: "United States", key: "unitedStates", width: 18 },
    { header: "South America", key: "southAmerica", width: 18 },
    { header: "Europe / Asia", key: "europeAsia", width: 18 },
    { header: "China", key: "china", width: 18 },
  ].filter((column) => !hiddenRegions.includes(column.key));

  const headerRow = sheet.getRow(1);
  headerRow.font = { bold: true };
  headerRow.fill = { type: "pattern", pattern: "solid", fgColor: { argb: "FFEFEFEF" } };
  headerRow.alignment = { vertical: "middle" };

  for (const part of rows) {
    sheet.addRow({
      itemNumber: part.itemNumber,
      description: part.description,
      salesClassification1: part.salesClassification1 ?? "",
      salesClassification2: part.salesClassification2 ?? "",
      salesClassification3: part.salesClassification3 ?? "",
      itemCategory: part.itemCategory ?? "",
      locationCount: part.locationCount,
      unitedStates: formatRegionPrice(part, "unitedStates"),
      southAmerica: formatRegionPrice(part, "southAmerica"),
      europeAsia: formatRegionPrice(part, "europeAsia"),
      china: formatRegionPrice(part, "china"),
    });
  }

  sheet.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: sheet.columns.length } };

  const arrayBuffer = await workbook.xlsx.writeBuffer();
  return Buffer.from(arrayBuffer);
}
