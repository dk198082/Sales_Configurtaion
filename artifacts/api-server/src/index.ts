import app from "./app";
import { logger } from "./lib/logger";
import { getCatalog } from "./lib/catalog-store";
import { startPictureSync } from "./lib/sharepoint-images";
import { missingProductionSettings } from "./lib/settings-check";
import { seedInitialSoftwarePackage } from "./lib/software-packages";
import { seedRequestedSoftwarePackages } from "./lib/seed-software-packages";
import { seedInitialPartPlacements, seedComputerPartPlacements, seedChamberPartPlacements, seedExtensometerPartPlacements, syncVectorExtensometerPlacements, seedHdtToolingPlacements, seedHorizontalToolingPlacements, seedMetalImpactPlacements, seedMfiToolingPlacements, seedMiscToolingPlacements, seedPlasticToolingPlacements, seedTorsionToolingPlacements, seedModelToolingPlacements, seedHardnessPlacements } from "./lib/part-placements";

const rawPort = process.env["PORT"];

if (!rawPort) {
  throw new Error(
    "PORT environment variable is required but was not provided.",
  );
}

const port = Number(rawPort);

if (Number.isNaN(port) || port <= 0) {
  throw new Error(`Invalid PORT value: "${rawPort}"`);
}

// Last line of defence: log anything that slipped through instead of letting one stray error stop
// the API server for every user. (Before this, any such error left all screens with "Failed to fetch".)
process.on("unhandledRejection", (reason) => {
  logger.error({ err: reason }, "Unhandled promise rejection (server keeps running)");
});
process.on("uncaughtException", (err) => {
  logger.error({ err }, "Uncaught exception (server keeps running)");
});

const seeds: [string, () => Promise<unknown>][] = [
  ["software package", seedInitialSoftwarePackage],
  ["requested software packages", seedRequestedSoftwarePackages],
  ["initial part placements", seedInitialPartPlacements],
  ["computer part placements", seedComputerPartPlacements],
  ["chamber part placements", seedChamberPartPlacements],
  ["extensometer part placements", seedExtensometerPartPlacements],
  ["vector extensometer placements", syncVectorExtensometerPlacements],
  ["HDT tooling placements", seedHdtToolingPlacements],
  ["horizontal tooling placements", seedHorizontalToolingPlacements],
  ["metal impact placements", seedMetalImpactPlacements],
  ["MFI tooling placements", seedMfiToolingPlacements],
  ["misc tooling placements", seedMiscToolingPlacements],
  ["plastic tooling placements", seedPlasticToolingPlacements],
  ["torsion tooling placements", seedTorsionToolingPlacements],
  ["model tooling placements", seedModelToolingPlacements],
  ["hardness placements", seedHardnessPlacements],
];

/**
 * The seeds only add missing default rows. They used to run before the server listened, and one
 * failure (for example the database being busy for a moment) stopped the server for good.
 * They now run after it listens, each one on its own, and failed ones are tried again later.
 */
async function runSeeds(attempt = 1): Promise<void> {
  const failed: string[] = [];
  for (const [name, seed] of seeds) {
    try {
      await seed();
    } catch (err) {
      failed.push(name);
      logger.warn({ err, seed: name, attempt }, "Startup seed failed; it will be tried again");
    }
  }
  if (failed.length && attempt < 5) {
    setTimeout(() => void runSeeds(attempt + 1), Math.min(60_000, 5_000 * 2 ** (attempt - 1))).unref();
  } else if (failed.length) {
    logger.error({ failed }, "Startup seeds still failing after 5 attempts; the app keeps running without them");
  }
}

app.listen(port, (err) => {
  if (err) {
    logger.error({ err }, "Error listening on port");
    process.exit(1);
  }
  logger.info({ port }, "Server listening");
  if (process.env.NODE_ENV === "production") {
    for (const { name, effect } of missingProductionSettings()) logger.warn({ setting: name }, `Setting ${name} is missing: ${effect}`);
  }
  void runSeeds();
  // Load the live catalog in the background so the first user does not wait for it.
  getCatalog().catch((error) => logger.warn({ err: error }, "Initial catalog load failed; it will retry on first use"));
  // Picture list + stored picture copies, in the background. Never on the request path.
  startPictureSync();
});
