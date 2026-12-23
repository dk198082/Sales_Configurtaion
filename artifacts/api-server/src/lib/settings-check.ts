import { authDisabled, missingAuthSettings } from "./auth";
import { blobStorageConfigured } from "./attachment-storage";
import { etoAppConfigured } from "./eto-app";
import { missingFoSettings } from "./fo-client";

/**
 * Names (never values) of settings that are missing for a full production start, so a new host such as
 * Azure shows in its first log lines what still has to be set. Nothing is refused here: each feature
 * still reports its own problem when it is used.
 */
export function missingProductionSettings(env: NodeJS.ProcessEnv = process.env): { name: string; effect: string }[] {
  const out: { name: string; effect: string }[] = [];
  if (!authDisabled()) {
    for (const name of missingAuthSettings()) out.push({ name, effect: "nobody can sign in" });
  }
  if (!env.AZURE_PG_HOST?.trim() && !env.DATABASE_URL?.trim()) out.push({ name: "AZURE_PG_HOST", effect: "no database" });
  if (!blobStorageConfigured(env)) out.push({ name: "AZURE_STORAGE_*", effect: "attachments and uploaded pictures cannot be stored" });
  if (!etoAppConfigured(env)) out.push({ name: "ETO_APP_API_KEY", effect: "New ETO Request and ETO Requests pages do not work" });
  if (!env.ETO_APP_URL?.trim()) out.push({ name: "ETO_APP_URL", effect: "ETO calls go to the Replit ETO app (default address)" });
  if (missingFoSettings().length) out.push({ name: missingFoSettings().join(", "), effect: "Create Order only marks the proposal Ordered; no sales order is created in F&O" });
  return out;
}
