import { Router, type IRouter, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";
import { and, asc, eq } from "drizzle-orm";
import { db, partPlacementsTable } from "@workspace/db";
import { getCatalog } from "../lib/catalog-store";
import {
  ListPartPlacementsParams, ListPartPlacementsResponse,
  CreatePartPlacementParams, CreatePartPlacementBody, CreatePartPlacementResponse,
  UpdatePartPlacementParams, UpdatePartPlacementBody, UpdatePartPlacementResponse,
  DeletePartPlacementParams,
} from "@workspace/api-zod";
import { PartPlacementError, assertUniquePlacement, normalizePlacement } from "../lib/part-placements";

const router: IRouter = Router();
function fail(res: Response, error: unknown) {
  if (error instanceof PartPlacementError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof Error && error.name === "ZodError") {
    res.status(400).json({ error: "Choose a valid quote path, step, System Type and Model Type." }); return;
  }
  throw error;
}

async function requirePart(itemNumber: string) {
  const catalog = await getCatalog();
  if (!catalog.partsByItem.has(itemNumber)) {
    throw new PartPlacementError(404, "Part not found in the Product Database.");
  }
}

router.get("/parts/:itemNumber/placements", async (req, res): Promise<void> => {
  try {
    const { itemNumber } = ListPartPlacementsParams.parse(req.params);
    const rows = await db.select().from(partPlacementsTable).where(eq(partPlacementsTable.itemNumber, itemNumber))
      .orderBy(asc(partPlacementsTable.id));
    res.json(ListPartPlacementsResponse.parse(rows));
  } catch (error) { fail(res, error); }
});

router.post("/parts/:itemNumber/placements", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { itemNumber } = CreatePartPlacementParams.parse(req.params);
    const input = normalizePlacement(CreatePartPlacementBody.parse(req.body));
    await requirePart(itemNumber);
    const row = await db.transaction(async (tx) => {
      await assertUniquePlacement(tx, itemNumber, input);
      const [created] = await tx.insert(partPlacementsTable).values({ ...input, itemNumber }).returning();
      return created!;
    });
    res.status(201).json(CreatePartPlacementResponse.parse(row));
  } catch (error) { fail(res, error); }
});

router.put("/parts/:itemNumber/placements/:placementId", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { itemNumber, placementId } = UpdatePartPlacementParams.parse(req.params);
    const input = normalizePlacement(UpdatePartPlacementBody.parse(req.body));
    const row = await db.transaction(async (tx) => {
      await assertUniquePlacement(tx, itemNumber, input, placementId);
      const [updated] = await tx.update(partPlacementsTable).set({ ...input, updatedAt: new Date() })
        .where(and(eq(partPlacementsTable.id, placementId), eq(partPlacementsTable.itemNumber, itemNumber))).returning();
      if (!updated) throw new PartPlacementError(404, "Location not found.");
      return updated;
    });
    res.json(UpdatePartPlacementResponse.parse(row));
  } catch (error) { fail(res, error); }
});

router.delete("/parts/:itemNumber/placements/:placementId", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { itemNumber, placementId } = DeletePartPlacementParams.parse(req.params);
    const deleted = await db.delete(partPlacementsTable)
      .where(and(eq(partPlacementsTable.id, placementId), eq(partPlacementsTable.itemNumber, itemNumber))).returning();
    if (!deleted.length) throw new PartPlacementError(404, "Location not found.");
    res.status(204).end();
  } catch (error) { fail(res, error); }
});
export default router;
