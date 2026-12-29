import { Router, type IRouter, type Response } from "express";
import { isSignedInAdmin, signedInUser } from "../middlewares/auth";
import { and, arrayContains, asc, eq, inArray, ne, or, sql } from "drizzle-orm";
import {
  db,
  appUsersTable,
  quoteTemplatesTable,
  quoteTemplateLinesTable,
  quoteTemplateSharesTable,
  type QuoteTemplate,
} from "@workspace/db";
import { getCatalog } from "../lib/catalog-store";
import {
  ListUsersResponse,
  ListTemplatesQueryParams,
  ListTemplatesResponse,
  CreateTemplateBody,
  CreateTemplateResponse,
  GetTemplateParams,
  GetTemplateResponse,
  UpdateTemplateParams,
  UpdateTemplateBody,
  UpdateTemplateResponse,
  DeleteTemplateParams,
  DeleteTemplateBody,
  SetTemplateSharesParams,
  SetTemplateSharesBody,
  SetTemplateSharesResponse,
} from "@workspace/api-zod";

const router: IRouter = Router();

// Coordinators may use Template Proposals but not create, change, share or delete them.
router.use("/templates", (req, res, next) => {
  if (req.method !== "GET" && req.method !== "HEAD" && signedInUser(res)?.role === "coordinator") {
    res.status(403).json({ error: "Coordinators cannot change Template Proposals.", code: "COORDINATOR_READ_ONLY" });
    return;
  }
  next();
});

type LineInput = {
  itemNumber: string;
  configurationCode: string | null;
  quantity: number;
  systemNumber: number | null;
  source?: Record<string, unknown> | null;
};

class HttpError extends Error {
  constructor(readonly status: number, message: string) { super(message); }
}

function sendError(res: Response, error: unknown) {
  if (error instanceof HttpError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof Error && error.name === "ZodError") { res.status(400).json({ error: "The template request is not valid." }); return; }
  throw error;
}

function cleanName(name: string) {
  const value = name.trim();
  if (!value) throw new HttpError(400, "Enter a template name.");
  return value;
}

// Source is navigation context only; strip anything that could carry pricing.
function cleanSource(source: Record<string, unknown> | null | undefined) {
  if (!source || typeof source !== "object") return null;
  const { discount: _d, prices: _p, optional: _o, ...rest } = source as Record<string, unknown>;
  return rest;
}

async function summaries(templates: QuoteTemplate[]) {
  if (templates.length === 0) return [];
  const ids = templates.map((t) => t.id);
  const ownerIds = [...new Set(templates.map((t) => t.ownerUserId).filter((id): id is number => id !== null))];
  const [counts, shares, owners] = await Promise.all([
    db.select({
      templateId: quoteTemplateLinesTable.templateId,
      lineCount: sql<number>`count(*)::int`,
      systemCount: sql<number>`count(distinct ${quoteTemplateLinesTable.systemNumber})::int`,
    }).from(quoteTemplateLinesTable).where(inArray(quoteTemplateLinesTable.templateId, ids)).groupBy(quoteTemplateLinesTable.templateId),
    db.select().from(quoteTemplateSharesTable).where(inArray(quoteTemplateSharesTable.templateId, ids)),
    db.select().from(appUsersTable).where(inArray(appUsersTable.id, ownerIds.length ? ownerIds : [-1])),
  ]);
  return templates.map((t) => {
    const count = counts.find((c) => c.templateId === t.id);
    return {
      id: t.id,
      name: t.name,
      scope: t.scope,
      priceListIds: t.scope === "system" ? t.priceListIds : [],
      ownerUserId: t.ownerUserId,
      ownerName: owners.find((o) => o.id === t.ownerUserId)?.name ?? null,
      sharedWithUserIds: shares.filter((s) => s.templateId === t.id).map((s) => s.userId).sort((a, b) => a - b),
      lineCount: count?.lineCount ?? 0,
      systemCount: count?.systemCount ?? 0,
      updatedAt: t.updatedAt,
    };
  });
}

async function detail(id: number) {
  const [template] = await db.select().from(quoteTemplatesTable).where(eq(quoteTemplatesTable.id, id));
  if (!template) throw new HttpError(404, "Template not found.");
  const [[summary], rawLines, catalog] = await Promise.all([
    summaries([template]),
    db.select({
      itemNumber: quoteTemplateLinesTable.itemNumber,
      configurationCode: quoteTemplateLinesTable.configurationCode,
      quantity: quoteTemplateLinesTable.quantity,
      systemNumber: quoteTemplateLinesTable.systemNumber,
      source: quoteTemplateLinesTable.source,
    })
      .from(quoteTemplateLinesTable)
      .where(eq(quoteTemplateLinesTable.templateId, id))
      .orderBy(asc(quoteTemplateLinesTable.position)),
    getCatalog(),
  ]);
  const lines = rawLines.map((line) => {
    const part = catalog.partsByItem.get(line.itemNumber);
    const prices = catalog.pricesByItem.get(line.itemNumber) ?? [];
    const price = prices.find((p) => p.configurationCode === line.configurationCode);
    return {
      ...line,
      description: part?.description ?? null,
      configurationName: price?.configurationName ?? null,
      source: (line.source ?? null) as Record<string, unknown> | null,
    };
  });
  return {
    ...summary!,
    lines,
  };
}

async function loadEditable(id: number, actingUserId: number | null | undefined, signedInAdmin: boolean | null = null) {
  const [template] = await db.select().from(quoteTemplatesTable).where(eq(quoteTemplatesTable.id, id));
  if (!template) throw new HttpError(404, "Template not found.");
  if (template.scope === "system" && signedInAdmin !== null) {
    // Signed in with Microsoft: the Admin Console role decides.
    if (!signedInAdmin) throw new HttpError(403, "Only Admin users can modify or delete System templates.");
  } else if (template.scope === "system" && actingUserId != null) {
    const [actor] = await db.select().from(appUsersTable).where(eq(appUsersTable.id, actingUserId));
    if (!actor || actor.name.trim().toLowerCase() !== "admin") {
      throw new HttpError(403, "Only Admin users can modify or delete System templates.");
    }
  }
  if (template.scope === "user" && template.ownerUserId !== actingUserId) {
    throw new HttpError(403, "Only the owner can change this User template.");
  }
  return template;
}

function lineRows(templateId: number, lines: LineInput[]) {
  return lines.map((line, position) => ({
    templateId,
    position,
    itemNumber: line.itemNumber.trim(),
    configurationCode: line.configurationCode,
    quantity: line.quantity,
    systemNumber: line.systemNumber,
    source: cleanSource(line.source),
  }));
}

async function requireUsers(ids: number[]) {
  if (ids.length === 0) return;
  const found = await db.select({ id: appUsersTable.id }).from(appUsersTable).where(inArray(appUsersTable.id, ids));
  if (found.length !== new Set(ids).size) throw new HttpError(400, "One or more selected users do not exist.");
}

router.get("/users", async (_req, res) => {
  let users = await db.select().from(appUsersTable).orderBy(asc(appUsersTable.name), asc(appUsersTable.id));
  const missing: { name: string; email: string | null }[] = [];
  if (!users.some((u) => u.name.toLowerCase() === "bobby tait")) {
    missing.push({ name: "Bobby Tait", email: "btait@tiniusolsen.com" });
  }
  if (!users.some((u) => u.name.toLowerCase() === "admin")) {
    missing.push({ name: "Admin", email: null });
  }
  if (missing.length > 0) {
    await db.insert(appUsersTable).values(missing);
    users = await db.select().from(appUsersTable).orderBy(asc(appUsersTable.name), asc(appUsersTable.id));
  }
  res.json(ListUsersResponse.parse(users.map(({ id, name, email }) => ({ id, name, email }))));
});

router.get("/templates", async (req, res) => {
  try {
  const { userId, priceListId } = ListTemplatesQueryParams.parse(req.query);
  const visible = userId
    ? or(
      eq(quoteTemplatesTable.scope, "system"),
      eq(quoteTemplatesTable.ownerUserId, userId),
      inArray(quoteTemplatesTable.id, db.select({ id: quoteTemplateSharesTable.templateId }).from(quoteTemplateSharesTable)
        .where(eq(quoteTemplateSharesTable.userId, userId))),
    )
    : eq(quoteTemplatesTable.scope, "system");
  const templates = await db.select().from(quoteTemplatesTable).where(and(visible,
    priceListId ? or(ne(quoteTemplatesTable.scope, "system"), arrayContains(quoteTemplatesTable.priceListIds, [priceListId])) : undefined))
    .orderBy(asc(sql`lower(${quoteTemplatesTable.name})`), asc(quoteTemplatesTable.id));
  res.json(ListTemplatesResponse.parse(await summaries(templates)));
  } catch (error) { sendError(res, error); }
});

router.post("/templates", async (req, res) => {
  try {
    const body = CreateTemplateBody.parse(req.body);
    if (body.scope === "system" && isSignedInAdmin(res) === false) throw new HttpError(403, "Only Admin users can create System templates.");
    const name = cleanName(body.name);
    const ownerUserId = body.scope === "user" ? body.ownerUserId ?? null : null;
    if (body.scope === "user") {
      if (!ownerUserId) throw new HttpError(400, "Choose who you are working as before saving a User template.");
      await requireUsers([ownerUserId]);
    }
    const id = await db.transaction(async (tx) => {
      const [created] = await tx.insert(quoteTemplatesTable).values({
        name, scope: body.scope, ownerUserId,
        ...(body.scope === "user" ? { priceListIds: [] } : body.priceListIds ? { priceListIds: [...new Set(body.priceListIds)] } : {}),
      }).returning();
      await tx.insert(quoteTemplateLinesTable).values(lineRows(created!.id, body.lines));
      return created!.id;
    });
    res.status(201).json(CreateTemplateResponse.parse(await detail(id)));
  } catch (error) { sendError(res, error); }
});

router.get("/templates/:templateId", async (req, res) => {
  try {
    const { templateId } = GetTemplateParams.parse(req.params);
    res.json(GetTemplateResponse.parse(await detail(templateId)));
  } catch (error) { sendError(res, error); }
});

router.patch("/templates/:templateId", async (req, res) => {
  try {
    const { templateId } = UpdateTemplateParams.parse(req.params);
    const body = UpdateTemplateBody.parse(req.body);
    const template = await loadEditable(templateId, body.actingUserId, isSignedInAdmin(res));
    if (body.priceListIds !== undefined && template.scope !== "system") {
      throw new HttpError(400, "Price List associations apply only to System templates.");
    }
    const name = body.name === undefined ? undefined : cleanName(body.name);
    await db.transaction(async (tx) => {
      await tx.update(quoteTemplatesTable).set({
        ...(name ? { name } : {}),
        ...(body.priceListIds !== undefined ? { priceListIds: [...new Set(body.priceListIds)] } : {}),
        updatedAt: new Date(),
      })
        .where(eq(quoteTemplatesTable.id, templateId));
      if (body.lines) {
        await tx.delete(quoteTemplateLinesTable).where(eq(quoteTemplateLinesTable.templateId, templateId));
        await tx.insert(quoteTemplateLinesTable).values(lineRows(templateId, body.lines));
      }
    });
    res.json(UpdateTemplateResponse.parse(await detail(templateId)));
  } catch (error) { sendError(res, error); }
});

router.delete("/templates/:templateId", async (req, res) => {
  try {
    const { templateId } = DeleteTemplateParams.parse(req.params);
    const body = DeleteTemplateBody.parse(req.body ?? {});
    await loadEditable(templateId, body.actingUserId, isSignedInAdmin(res));
    await db.delete(quoteTemplatesTable).where(eq(quoteTemplatesTable.id, templateId));
    res.status(204).end();
  } catch (error) { sendError(res, error); }
});

router.put("/templates/:templateId/shares", async (req, res) => {
  try {
    const { templateId } = SetTemplateSharesParams.parse(req.params);
    const body = SetTemplateSharesBody.parse(req.body);
    const template = await loadEditable(templateId, body.actingUserId, isSignedInAdmin(res));
    if (template.scope !== "user") throw new HttpError(400, "System templates are already available to everyone.");
    const userIds = [...new Set(body.userIds)].filter((id) => id !== template.ownerUserId);
    await requireUsers(userIds);
    await db.transaction(async (tx) => {
      await tx.delete(quoteTemplateSharesTable).where(eq(quoteTemplateSharesTable.templateId, templateId));
      if (userIds.length) await tx.insert(quoteTemplateSharesTable).values(userIds.map((userId) => ({ templateId, userId })));
    });
    res.json(SetTemplateSharesResponse.parse(await detail(templateId)));
  } catch (error) { sendError(res, error); }
});

export default router;
