/**
 * Coordinators: Sales Coordinators who see the proposals, opportunities and related data of a team of RMs.
 *
 *   SALES_CONFIGURATOR_COORDINATOR1_EMAIL  the Coordinator 1 people (their own sign-in emails, comma or semicolon separated)
 *   SALES_CONFIGURATOR_COORDINATOR1_TEAM   the RMs whose data they see (optional; default: TEAM_1 below)
 *   SALES_CONFIGURATOR_COORDINATOR2_EMAIL  the Coordinator 2 people
 *   SALES_CONFIGURATOR_COORDINATOR2_TEAM   their RMs (optional; default: TEAM_2 below)
 *
 * A coordinator sees an opportunity when its owner's email (or name) is in the team, and a proposal when it was
 * created by, or is Prepared By, someone in the team. Their own records are always included. They work like
 * Sales users otherwise, but cannot change master data: Product Database, Sales Groups, Software Packages,
 * Template Proposals.
 */
import { sql } from "drizzle-orm";
import { appUsersTable, db } from "@workspace/db";

export type CoordinatorGroup = 1 | 2;

/** The RMs of Coordinator 1, as listed in "change-2" (24 Dec 2026). */
export const TEAM_1 = [
  "ABhat@tiniusolsen.com", "fday@tiniusolsen.com", "THutchison@tiniusolsen.com", "Kostas.Fotiadis@tiniusolsen.co.uk",
  "JRoutley@tiniusolsen.com", "PStewart@tiniusolsen.com", "Tahir.Naseer@tiniusolsen.co.uk", "VZhu@tiniusolsen.com",
];
/** The RMs of Coordinator 2, as listed in "change-2" (24 Dec 2026). */
export const TEAM_2 = [
  "JBrumbaugh@tiniusolsen.com", "gelsing@tiniusolsen.com", "Henry.Bayfield@tiniusolsen.co.uk", "KAnand@tiniusolsen.com",
  "TLyman@tiniusolsen.com", "KSippel@tiniusolsen.com", "JStrum@tiniusolsen.com", "IWeng@tiniusolsen.com", "YJaipal@tiniusolsen.com",
];

/** "a@x.com, b@x.com; <c@x.com>" → ["a@x.com", "b@x.com", "c@x.com"] (lower case, no duplicates). */
export function emailList(value: string | undefined): string[] {
  return [...new Set((value ?? "").split(/[,;\s]+/).map((e) => e.trim().replace(/^<|>$/g, "").toLowerCase()).filter((e) => e.includes("@")))];
}

export function coordinatorConfig(env: NodeJS.ProcessEnv = process.env) {
  const group = (n: CoordinatorGroup, fallback: string[]) => {
    const team = emailList(env[`SALES_CONFIGURATOR_COORDINATOR${n}_TEAM`]);
    return {
      members: emailList(env[`SALES_CONFIGURATOR_COORDINATOR${n}_EMAIL`]),
      team: team.length ? team : fallback.map((e) => e.toLowerCase()),
    };
  };
  return { 1: group(1, TEAM_1), 2: group(2, TEAM_2) } as const;
}

/** Which coordinator group an email belongs to (Coordinator 1 first if listed in both), or null. */
export function coordinatorGroupFor(email: string, env: NodeJS.ProcessEnv = process.env): CoordinatorGroup | null {
  const e = email.trim().toLowerCase();
  const c = coordinatorConfig(env);
  if (c[1].members.includes(e)) return 1;
  if (c[2].members.includes(e)) return 2;
  return null;
}

export type CoordinatorTeam = {
  group: CoordinatorGroup;
  /** Team emails plus the coordinator's own, lower case. */
  emails: string[];
  /** Names of those people as this app knows them (app users), lower case, single spaces. */
  names: string[];
  /** Their app user ids (for "created by"). */
  userIds: number[];
};

const teamCache = new Map<string, { at: number; team: CoordinatorTeam }>();

/** The team a signed-in coordinator sees; null for everyone else. Cached for 5 minutes. */
export async function coordinatorTeam(user: { role: string; email: string; name: string; appUserId: number; coordinatorGroup?: CoordinatorGroup | null } | null): Promise<CoordinatorTeam | null> {
  if (!user || user.role !== "coordinator") return null;
  const group = user.coordinatorGroup ?? coordinatorGroupFor(user.email);
  if (!group) return null;
  const emails = [...new Set([...coordinatorConfig()[group].team, user.email.trim().toLowerCase()])];
  const key = `${group}|${emails.join(",")}`;
  const hit = teamCache.get(key);
  if (hit && Date.now() - hit.at < 5 * 60_000) {
    return { ...hit.team, userIds: [...new Set([...hit.team.userIds, user.appUserId])] };
  }
  const rows = await db.select({ id: appUsersTable.id, name: appUsersTable.name }).from(appUsersTable)
    .where(sql`lower(trim(${appUsersTable.email})) in (${sql.join(emails.map((e) => sql`${e}`), sql`, `)})`);
  const norm = (n: string) => n.trim().toLowerCase().replace(/\s+/g, " ");
  const team: CoordinatorTeam = {
    group,
    emails,
    names: [...new Set([...rows.map((r) => norm(String(r.name ?? ""))), norm(user.name)].filter(Boolean))],
    userIds: [...new Set([...rows.map((r) => Number(r.id)), user.appUserId])],
  };
  teamCache.set(key, { at: Date.now(), team });
  return team;
}
