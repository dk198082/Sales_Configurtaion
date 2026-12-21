import type { SoftwarePackageInput } from "@workspace/api-zod";

type PackageRow = readonly [sc1: string, platform: string, library: string, afms: readonly string[]];

// The supplied initial package table, excluding the entire AFM11 Retrofit row.
const rows: readonly PackageRow[] = [
  ["HDT", "PP4", "L2", []],
  ["Hardness", "PP7", "L5", []],
  ["L-Series", "PP2", "L2", []],
  ["MFI", "PP3", "L2", []],
  ["Met-Impact", "PP5", "L1", []],
  ["Plas-Impac", "PP5", "L2", []],
  ["Retrofit", "PP1", "L1", ["AFM5"]],
  ["Retrofit", "PP1", "L1", []],
  ["SL-Series", "PP1", "L1", ["AFM5"]],
  ["SL-Series", "PP1", "L1", []],
  ["SL-Series", "PP1", "L1", ["AFM3", "AFM5"]],
  ["ST-Series", "PP2", "L2", []],
  ["ST-Series", "PP2", "L1", []],
  ["Torsion", "PP1", "L1", ["AFM5"]],
  ["Torsion", "PP2", "L1", ["AFM5"]],
];

export const INITIAL_SOFTWARE_PACKAGES: SoftwarePackageInput[] = rows.map(([sc1, platform, library, afms]) => ({
  name: `${sc1} Software Package${rows.filter((row) => row[0] === sc1).length > 1
    ? ` — ${[platform, library, ...afms].join(" / ")}` : ""}`,
  sc1,
  lines: [
    { itemNumber: "21001197", configurationCode: `21001197-${platform}`, quantity: 1, discountPercent: 0 },
    { itemNumber: `21001197H-${library}`, configurationCode: null, quantity: 1, discountPercent: 100 },
    ...afms.map((afm) => ({ itemNumber: `21001197H-${afm}`, configurationCode: null, quantity: 1, discountPercent: 0 })),
  ],
}));

/** Names and display order are not part of the package's contents. */
export function softwarePackageContentsKey(pkg: Pick<SoftwarePackageInput, "sc1" | "lines">) {
  return JSON.stringify([pkg.sc1, pkg.lines.map((line) =>
    JSON.stringify([line.itemNumber, line.configurationCode, line.quantity, line.discountPercent ?? 0])).sort()]);
}
