import { Router, type IRouter } from "express";
import { eq } from "drizzle-orm";
import { db, proposalAttachmentsTable, proposalsTable } from "@workspace/db";
import {
  FoError, checkEntityFields, foConfig, foConfigured, foPost, foQuery, missingFoSettings, odataString,
} from "../lib/fo-client";
import {
  FO_ENTITIES, allItemCandidates, blockingProblems, buildFoPlan, writtenFields,
  type FoCheck, type FoPlan, type FoProposal, type FoProposalItem,
 type FoLookups,
} from "../lib/fo-order";
import {
  attachmentRestriction, attachmentType, catalogLookup, chargeCodes, loadFoOrders, personnelNumberFor, proposalAttachments,
  proposalOpportunity, repairLevel, salesType,
  proposalLocked, saveFoOrder, salesOrderNotes, withProposalLock, type FoOrderRecord,
 orderContact, type OrderContact,
} from "../lib/fo-lookups";
import { signedInUser } from "../middlewares/auth";
import { blobNameFor, downloadAttachmentBuffer } from "../lib/attachment-storage";
import { logger } from "../lib/logger";
import { isProposalOrderedOrLinkedToFo, proposalLockedErrorMessage } from "../lib/proposal-lock";

/**
 * Create a sales order in Dynamics 365 F&O from an accepted proposal.
 *   GET  /api/proposals/:id/fo-order   readiness checks, what will be sent, and any order already made
 *   POST /api/proposals/:id/fo-order   creates it: header → notes → charges → lines → files (proposal attachments)
 * Each step is saved (app.fo_sales_orders), so a retry continues the same F&O order instead of making a new one.
 */
const router: IRouter = Router();

const str = (v: unknown) => (typeof v === "string" ? v.trim() : "");

async function loadProposal(id: number): Promise<FoProposal | null> {
  const [row] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
  if (!row) return null;
  let items: FoProposalItem[] = [];
  let details: Record<string, unknown> = {};
  try {
    const parsed = JSON.parse(row.itemsJson);
    items = (Array.isArray(parsed) ? parsed : parsed?.items) ?? [];
  } catch { items = []; }
  try { details = JSON.parse(row.detailsJson) ?? {}; } catch { details = {}; }
  return {
    id: row.id,
    proposalNumber: row.proposalNumber,
    opportunityId: row.opportunityid ?? null,
    status: row.status,
    customerCompany: row.customerCompany,
    endUser: row.endUser,
    priceListId: row.priceListId,
    quoteType: row.quoteType,
    systemCount: row.systemCount,
    items,
    details,
    shipping: {
      street1: row.shippingStreet1, street2: row.shippingStreet2, street3: row.shippingStreet3,
      city: row.shippingCity, state: row.shippingState, postalCode: row.shippingPostalCode, country: row.shippingCountry,
    },
  };
}

/** Item numbers released for the company in F&O (in groups, so the address stays short). */
async function releasedItems(dataAreaId: string, candidates: string[]): Promise<Set<string>> {
  const found = new Set<string>();
  for (let i = 0; i < candidates.length; i += 15) {
    const group = candidates.slice(i, i + 15);
    const filter = `dataAreaId eq ${odataString(dataAreaId)} and (${group.map((c) => `ItemNumber eq ${odataString(c)}`).join(" or ")})`;
    const rows = await foQuery<{ ItemNumber: string }>(FO_ENTITIES.releasedProducts, filter, ["ItemNumber", "dataAreaId"]);
    for (const r of rows) found.add(String(r.ItemNumber).toUpperCase());
  }
  return found;
}

/** Builds the plan, including the checks that need F&O (released items, fields on each entity). */
async function preparePlan(p: FoProposal, records: FoOrderRecord[] = []): Promise<FoPlan> {
  const current = currentRecord(records);
  const d = p.details;
  const codes = chargeCodes(p.items.map((i) => i.itemNumber));
  const [opp, personnel, catalog, notes, attachments] = await Promise.all([
    proposalOpportunity(str(d.opportunityId) || str(p.opportunityId), str(d.companyCode), {
      id: str(d.contactId), email: str(d.contactEmail), name: str(d.contactName), accountId: str(d.customerId),
    }, p.proposalNumber).catch((err) => {
      logger.warn({ err }, "crm.vw_proposal_opportunities could not be read");
      return { row: null, columns: { additionalSupport: false, contactMapped: false }, reason: `crm.vw_proposal_opportunities could not be read: ${(err as Error).message}` };
    }),
    personnelNumberFor(str(d.preparedByEmail), str(d.preparedBy)).catch((err) => {
      logger.warn({ err }, "d365fo.vw_sales_users could not be read");
      return null;
    }),
    catalogLookup(),
    salesOrderNotes(p.proposalNumber),
    proposalAttachments(p.id),
  ]);
  // The order's contact, read live from crm.contact: the contact selected on the proposal, else the opportunity's.
  const oppRow = opp.row as { opportunityContactId?: string | null; opportunityCustomerId?: string | null } | null;
  const contact = await orderContact({
    contactId: str(d.contactId), contactEmail: str(d.contactEmail), contactName: str(d.contactName),
    accountId: str(d.customerId) || str(oppRow?.opportunityCustomerId), companyCode: str(d.companyCode),
    opportunityContactId: oppRow?.opportunityContactId ?? null,
  }).catch((err) => {
    logger.warn({ err }, "crm.contact could not be read for the order's contact");
    return { source: null, contactId: null, label: null, mapped: false, mappedRaw: null, number: null, numberColumn: null,
      problem: `crm.contact could not be read: ${(err as Error).message}` } satisfies OrderContact;
  });
  const base = {
    contact,
    opportunity: opp.row, opportunityColumns: opp.columns, opportunityNote: opp.reason, personnelNumber: personnel, catalog, notes,
    chargeCodes: codes, repairLevel: repairLevel(), salesType: salesType(),
    attachments, attachmentType: attachmentType(), attachmentRestriction: attachmentRestriction(),
  };
  const draft = buildFoPlan(p, { ...base, releasedItems: null });
  if (!foConfigured() || !draft.dataAreaId) return draft;

  const extra: FoCheck[] = [];
  let released: Set<string> | null = null;
  let foCustomer: FoLookups["foCustomer"];
  let foContact: FoLookups["foContact"];
  const account = str(d.accountNumber);
  const contactNumber = !contact.problem && contact.mapped ? str(contact.number) : "";
  const env = foConfig().environment;
  // A key value that cannot exist: F&O answers from its index at once, and still refuses unknown fields.
  const noMatch = `dataAreaId eq ${odataString(draft.dataAreaId ?? "")} and SalesOrderNumber eq '#field-check#'`;
  const fieldProblems: string[] = [];
  const fieldsSlow: string[] = [];
  const checkedFields = new Map<string, Set<string>>();
  const checkFields = (fields: ReturnType<typeof writtenFields>) => {
    const keys = (["header", "notes", "charges", "lines"] as const).filter((k) => fields[k].length);
    return Promise.all(keys.map(async (key) => {
      const done = checkedFields.get(key) ?? new Set<string>();
      const todo = fields[key].filter((f) => !done.has(f));
      if (!todo.length) return;
      todo.forEach((f) => done.add(f));
      checkedFields.set(key, done);
      try {
        const problem = await checkEntityFields(FO_ENTITIES[key], fields[key], noMatch);
        if (problem) fieldProblems.push(problem);
      } catch (err) {
        // A timeout or connection problem is not a missing field: F&O checks the fields again when the order is created.
        fieldsSlow.push(`${FO_ENTITIES[key]}: ${foMessage(err)}`);
      }
    }));
  };

  // Everything F&O is asked runs at the same time: released items, customer, contact person, an existing order
  // for this proposal, and the fields the app writes (taken from the plan without F&O data; any field the final
  // plan adds is checked afterwards).
  const lookups = Promise.all([
    releasedItems(draft.dataAreaId, allItemCandidates(p, codes)),
    // The customer by its key (company + account): F&O answers from its index.
    account
      ? foQuery<{ CustomerGroupId?: string; PartyNumber?: string }>(FO_ENTITIES.customers,
        `dataAreaId eq ${odataString(draft.dataAreaId)} and CustomerAccount eq ${odataString(account)}`,
        ["CustomerAccount", "CustomerGroupId", "PartyNumber", "dataAreaId"], 1)
        .then((rows) => (rows[0] ? { customerGroupId: str(rows[0].CustomerGroupId) || null, partyNumber: str(rows[0].PartyNumber) || null } : null))
      : Promise.resolve(undefined),
    // The contact person by its key (company + ContactPersonId).
    contactNumber
      ? foQuery<{ AssociatedPartyNumber?: string; ContactPersonName?: string; IsInactive?: string }>(FO_ENTITIES.contactPersons,
        `dataAreaId eq ${odataString(draft.dataAreaId)} and ContactPersonId eq ${odataString(contactNumber)}`,
        ["ContactPersonId", "AssociatedPartyNumber", "ContactPersonName", "IsInactive", "dataAreaId"], 1)
        .then((rows) => (rows[0] ? {
          associatedPartyNumber: str(rows[0].AssociatedPartyNumber) || null,
          name: str(rows[0].ContactPersonName) || null,
          inactive: str(rows[0].IsInactive) === "Yes",
        } : null))
      : Promise.resolve(undefined),
  ]).then(([r, c, ct]) => { released = r; foCustomer = c; foContact = ct; })
    .catch((err) => { extra.push({ id: "fo-connection", ok: false, severity: "error", label: "F&O can be reached", detail: foMessage(err) }); });

  // An order for this proposal already in this F&O (e.g. made by hand, or by an earlier run whose record was
  // lost): asked by customer + CRM quote number, so F&O reads only that customer's orders. Skipped once this app
  // has started the order here (then Continue adopts it).
  const duplicate = account && draft.dataAreaId && !current?.salesOrderNumber && !current?.done.headerTried
    ? foQuery<{ SalesOrderNumber: string }>(FO_ENTITIES.header,
      `dataAreaId eq ${odataString(draft.dataAreaId)} and OrderingCustomerAccountNumber eq ${odataString(account)} and CRMQuoteNum eq ${odataString(p.proposalNumber)}`,
      ["SalesOrderNumber", "dataAreaId"], 1)
      .then((found) => ({ found: found[0] ?? null, error: null as string | null }))
      .catch((err) => ({ found: null, error: foMessage(err) }))
    : Promise.resolve(null);

  const [, dup] = await Promise.all([lookups, duplicate, checkFields(writtenFields(draft))]);
  if (released && dup) {
    if (dup.error) {
      extra.push({ id: "no-duplicate", ok: false, severity: "warning", label: `No sales order for ${p.proposalNumber} in F&O ${env} yet`, detail: `Could not be checked: ${dup.error}` });
    } else {
      extra.push({
        id: "no-duplicate", ok: !dup.found, severity: "error",
        label: `No sales order for ${p.proposalNumber} in F&O ${env} yet`,
        ...(dup.found ? { detail: `F&O ${env} already has sales order ${dup.found.SalesOrderNumber} for ${p.proposalNumber} (customer ${account}). A second one is not created.` } : {}),
      });
    }
  }
  // Already ordered or linked to an F&O sales order (in this or another environment): never allow creating a new order.
  const completedOrOtherOrder = records.find(
    (r) => r.status === "completed" || (r.baseUrl !== foConfig().baseUrl && Boolean(r.salesOrderNumber)),
  );
  if ((p.status === "ordered" || Boolean(completedOrOtherOrder)) && !draft.checks.some((c) => c.id === "already-ordered")) {
    const fo = (d.foSalesOrder ?? null) as { salesOrderNumber?: string; environment?: string } | null;
    const other = completedOrOtherOrder ?? records.find((r) => r.salesOrderNumber);
    const where = fo?.salesOrderNumber ? `in F&O ${fo.environment ?? ""} (${fo.salesOrderNumber})`.replace("  ", " ")
      : other?.salesOrderNumber ? `in F&O ${other.environment} (${other.salesOrderNumber})` : "already";
    extra.push({
      id: "already-ordered", ok: false, severity: "error", label: "Proposal is not ordered yet",
      detail: `It was already ordered ${where}. A new sales order cannot be created from an ordered proposal.`,
    });
  }
  const plan = buildFoPlan(p, { ...base, releasedItems: released, foCustomer, foContact });
  if (released) {
    await checkFields(writtenFields(plan)); // only fields the draft did not have
    extra.push({
      id: "fo-fields", ok: fieldProblems.length === 0, severity: "error",
      label: `F&O ${env} has every field the app writes`, ...(fieldProblems.length ? { detail: fieldProblems.join(" | ") } : {}),
    });
    if (fieldsSlow.length) {
      extra.push({
        id: "fo-fields-unchecked", ok: false, severity: "warning", label: "Every entity's fields could be checked",
        detail: `Not checked, F&O will check them when the order is created: ${fieldsSlow.join(" | ")}`,
      });
    }
  }
  return { ...plan, checks: [...plan.checks, ...extra] };
}

function foMessage(err: unknown): string {
  if (err instanceof FoError) return err.detail ? `${err.message} ${err.detail}` : err.message;
  return err instanceof Error ? err.message : String(err);
}

function summary(plan: FoPlan) {
  const h = plan.header;
  return {
    dataAreaId: plan.dataAreaId,
    currency: plan.currency,
    header: h,
    notes: plan.notes.map((n) => ({ name: n.body.Name, restriction: n.body.AccessRestriction })),
    charges: plan.charges.map((c) => ({ code: c.body.SalesChargeCode, description: c.body.ChargeDescription, amount: c.body.FixedChargeAmount })),
    lines: plan.lines.map((l) => ({
      position: l.position, proposalItem: l.source, itemNumber: l.body.ItemNumber, description: l.body.ItemDesc,
      quantity: l.body.OrderedSalesQuantity, salesPrice: l.body.SalesPrice, discountPerUnit: l.body.LineDiscountAmount,
      configuration: l.body.ProductConfigurationId ?? null,
    })),
    files: plan.files.map((f) => ({ fileName: f.fileName, sizeBytes: f.sizeBytes })),
  };
}

function currentRecord(records: FoOrderRecord[]) {
  return records.find((r) => r.baseUrl === foConfig().baseUrl) ?? null;
}

router.get("/proposals/:id/fo-order", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    const p = Number.isInteger(id) && id > 0 ? await loadProposal(id) : null;
    if (!p) { res.status(404).json({ error: "Proposal not found." }); return; }
    const records = await loadFoOrders(id);
    const configured = foConfigured();
    const plan = await preparePlan(p, records);
    const curr = currentRecord(records);
    const activeOrder = curr && (curr.status !== "failed" || Boolean(curr.salesOrderNumber))
      ? { ...curr, lastError: null }
      : null;
    res.json({
      configured,
      missingSettings: configured ? [] : missingFoSettings(),
      environment: foConfig().environment,
      checks: plan.checks,
      ready: configured && blockingProblems(plan).length === 0,
      preview: summary(plan),
      order: activeOrder,
      otherOrders: records
        .filter((r) => r.baseUrl !== foConfig().baseUrl && Boolean(r.salesOrderNumber))
        .map((r) => ({ environment: r.environment, salesOrderNumber: r.salesOrderNumber, status: r.status })),
    });
  } catch (err) {
    next(err);
  }
});

router.post("/proposals/:id/fo-order", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!foConfigured()) {
      res.status(503).json({ error: `The F&O connection is not set up (missing: ${missingFoSettings().join(", ")}).` });
      return;
    }
    // The order is created in the background (F&O can take minutes for a large order, longer than a web request
    // may stay open behind Azure or Replit): the answer comes once the checks pass and the run has started, and
    // the dialog follows the run with GET /proposals/:id/fo-order/progress.
    let answer!: (r: { status: number; body: unknown }) => void;
    const answered = new Promise<{ status: number; body: unknown }>((resolve) => { answer = resolve; });
    const job = withProposalLock(id, async () => {
      const p = Number.isInteger(id) && id > 0 ? await loadProposal(id) : null;
      if (!p) return answer({ status: 404, body: { error: "Proposal not found." } });
      const records = await loadFoOrders(id);
      const existing = currentRecord(records);
      const completedOrOther = records.find(
        (r) => r.status === "completed" || (r.baseUrl !== foConfig().baseUrl && Boolean(r.salesOrderNumber)),
      );
      if (isProposalOrderedOrLinkedToFo(p) || completedOrOther) {
        return answer({
          status: 409,
          body: {
            error: proposalLockedErrorMessage(p),
            locked: true,
            order: existing ?? completedOrOther ?? null,
          },
        });
      }
      const plan = await preparePlan(p, records);
      const blocking = blockingProblems(plan);
      if (blocking.length) {
        return answer({ status: 409, body: { error: "The order cannot be created yet.", checks: plan.checks } });
      }
      const config = foConfig();
      const dataAreaId = plan.dataAreaId!;
      const freshStart = !existing?.salesOrderNumber;
      const record: Omit<FoOrderRecord, "updatedAt"> = {
        proposalId: id, baseUrl: config.baseUrl, environment: config.environment, dataAreaId,
        salesOrderNumber: existing?.salesOrderNumber ?? null, status: "in_progress",
        done: freshStart
          ? { notes: [], charges: [], lines: [], files: [] }
          : { ...existing.done, notes: existing.done.notes ?? [], charges: existing.done.charges ?? [], lines: existing.done.lines ?? [], files: existing.done.files ?? [] },
        lastError: null,
        createdBy: (freshStart ? null : existing?.createdBy) ?? signedInUser(res)?.name ?? null,
      };
      record.done.totals = { notes: plan.notes.length, charges: plan.charges.length, lines: plan.lines.length, files: plan.files.length };
      record.done.step = "header";
      await saveFoOrder(record);
      answer({ status: 202, body: { running: true, order: { ...record, updatedAt: new Date().toISOString() } } });
      let step = "header";
      try {
        // ── Header ─────────────────────────────────────────────────────────
        if (!record.salesOrderNumber) {
          // Only when an earlier run posted the header and lost the answer (e.g. a timeout) can it already be in
          // F&O: then look it up by proposal number. A first run skips this search.
          const found = record.done.headerTried ? await foQuery<{ SalesOrderNumber: string }>(
            FO_ENTITIES.header,
            `dataAreaId eq ${odataString(dataAreaId)} and OrderingCustomerAccountNumber eq ${odataString(str(p.details.accountNumber))} and CRMQuoteNum eq ${odataString(p.proposalNumber)}`,
            ["SalesOrderNumber", "dataAreaId"], 1,
          ) : [];
          if (found[0]?.SalesOrderNumber) {
            record.salesOrderNumber = found[0].SalesOrderNumber;
          } else {
            record.done.headerTried = true;
            await saveFoOrder(record);
            const created = await foPost<{ SalesOrderNumber?: string }>(FO_ENTITIES.header, plan.header);
            if (!created?.SalesOrderNumber) throw new Error("F&O created the header but did not return a sales order number.");
            record.salesOrderNumber = created.SalesOrderNumber;
          }
          await saveFoOrder(record);
        }
        const so = record.salesOrderNumber!;
        const onOrder = `dataAreaId eq ${odataString(dataAreaId)} and SalesOrderNumber eq ${odataString(so)}`;

        // ── Notes ──────────────────────────────────────────────────────────
        step = "notes";
        record.done.step = step;
        if (plan.notes.some((n) => !record.done.notes.includes(n.key))) {
          const there = new Set((await foQuery<{ Name: string }>(FO_ENTITIES.notes, onOrder, ["Name"])).map((r) => r.Name));
          for (const note of plan.notes) {
            if (record.done.notes.includes(note.key)) continue;
            if (!there.has(note.key)) await foPost(FO_ENTITIES.notes, { ...note.body, SalesOrderNumber: so });
            record.done.notes.push(note.key);
            await saveFoOrder(record);
          }
        }

        // ── Charges ────────────────────────────────────────────────────────
        step = "charges";
        record.done.step = step;
        if (plan.charges.some((c) => !record.done.charges.includes(c.key))) {
          const there = new Set((await foQuery<{ ChargeLineNumber: number }>(FO_ENTITIES.charges, onOrder, ["ChargeLineNumber"])).map((r) => String(Number(r.ChargeLineNumber))));
          for (const charge of plan.charges) {
            if (record.done.charges.includes(charge.key)) continue;
            if (!there.has(charge.key)) await foPost(FO_ENTITIES.charges, { ...charge.body, SalesOrderNumber: so });
            record.done.charges.push(charge.key);
            await saveFoOrder(record);
          }
        }

        // ── Lines ──────────────────────────────────────────────────────────
        step = "lines";
        record.done.step = step;
        if (plan.lines.some((l) => !record.done.lines.includes(l.key))) {
          const there = new Set((await foQuery<{ CustomersLineNumber: number }>(FO_ENTITIES.lines, onOrder, ["CustomersLineNumber"])).map((r) => String(Number(r.CustomersLineNumber))));
          for (const line of plan.lines) {
            if (record.done.lines.includes(line.key)) continue;
            if (!there.has(line.key)) {
              try {
                await foPost(FO_ENTITIES.lines, { ...line.body, SalesOrderNumber: so });
              } catch (err) {
                throw Object.assign(err instanceof Error ? err : new Error(String(err)), { line: `line ${line.position} (${line.source})` });
              }
            }
            record.done.lines.push(line.key);
            await saveFoOrder(record);
          }
        }

        // ── Files: the proposal's attachments ──────────────────────────────
        step = "files";
        record.done.step = step;
        if (plan.files.some((f) => !record.done.files.includes(f.key))) {
          const there = new Set((await foQuery<{ AttachmentDescription: string }>(FO_ENTITIES.notes, onOrder, ["AttachmentDescription"])).map((r) => r.AttachmentDescription));
          for (const file of plan.files) {
            if (record.done.files.includes(file.key)) continue;
            if (!there.has(file.body.AttachmentDescription as string)) {
              const blobName = blobNameFor((await attachmentPath(id, file.attachmentId)) ?? "", id);
              const bytes = blobName ? await downloadAttachmentBuffer(blobName) : null;
              if (!bytes) throw Object.assign(new Error(`The file "${file.fileName}" could not be read from storage.`), { line: `file ${file.fileName}` });
              try {
                await foPost(FO_ENTITIES.notes, { ...file.body, SalesOrderNumber: so, Attachment: bytes.toString("base64") });
              } catch (err) {
                throw Object.assign(err instanceof Error ? err : new Error(String(err)), { line: `file ${file.fileName}` });
              }
            }
            record.done.files.push(file.key);
            await saveFoOrder(record);
          }
        }

        // ── Done: mark the proposal Ordered ────────────────────────────────
        record.status = "completed";
        record.done.step = "done";
        await saveFoOrder(record);
        await markOrdered(id, so, config.environment, dataAreaId, record.createdBy);
        logger.info({ proposalId: id, salesOrderNumber: so }, "F&O order created");
      } catch (err) {
        const where = (err as { line?: string }).line ? `${step}, ${(err as { line: string }).line}` : step;
        record.status = "failed";
        record.lastError = `Stopped at ${where}: ${foMessage(err)}`;
        await saveFoOrder(record).catch(() => undefined);
        logger.error({ err, proposalId: id, step: where }, "F&O order creation stopped");
        answer({ status: 502, body: { error: record.lastError, step, order: { ...record, updatedAt: new Date().toISOString() } } });
      }
    });
    job.then((r) => {
      if (r === "busy") answer({ status: 409, body: { error: "An order is already being created for this proposal. Wait a moment and refresh.", running: true } });
    }).catch((err) => {
      logger.error({ err, proposalId: id }, "F&O order run failed");
      answer({ status: 500, body: { error: foMessage(err) } });
    });
    const result = await answered;
    res.status(result.status).json(result.body);
  } catch (err) {
    next(err);
  }
});

router.get("/proposals/:id/fo-order/progress", async (req, res, next) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id) || id <= 0) { res.status(404).json({ error: "Proposal not found." }); return; }
    const order = currentRecord(await loadFoOrders(id));
    const running = order?.status === "in_progress" ? await proposalLocked(id) : false;
    // in_progress with no run holding the lock: the server stopped mid-way (restart or deploy).
    if (order?.status === "in_progress" && !running) {
      order.status = "failed";
      order.lastError = order.lastError ?? `Stopped at ${order.done.step ?? "header"}: the app restarted while the order was being created. Continue picks up where it stopped.`;
    }
    res.json({ running, order });
  } catch (err) {
    next(err);
  }
});

async function attachmentPath(proposalId: number, attachmentId: number): Promise<string | null> {
  const [row] = await db.select().from(proposalAttachmentsTable).where(eq(proposalAttachmentsTable.id, attachmentId));
  return row && row.proposalId === proposalId ? row.storagePath : null;
}

/** Ordered, with the F&O order number kept on the proposal (details.foSalesOrder). */
async function markOrdered(id: number, salesOrderNumber: string, environment: string, dataAreaId: string, by: string | null) {
  const [row] = await db.select().from(proposalsTable).where(eq(proposalsTable.id, id));
  if (!row) return;
  let details: Record<string, unknown> = {};
  try { details = JSON.parse(row.detailsJson) ?? {}; } catch { details = {}; }
  details.foSalesOrder = { salesOrderNumber, environment, dataAreaId, createdBy: by, createdAt: new Date().toISOString() };
  const detailsJson = JSON.stringify(details);
  await db.update(proposalsTable).set({ status: "ordered", detailsJson, updatedAt: new Date() }).where(eq(proposalsTable.id, id));
}

export default router;
