import { Router, type IRouter, type Response } from "express";
import { requireAdmin } from "../middlewares/auth";
import { asc, eq } from "drizzle-orm";
import { db, softwarePackagesTable, softwarePackageLinesTable } from "@workspace/db";
import {
  ListSoftwarePackagesQueryParams, ListSoftwarePackagesResponse,
  GetSoftwarePackageParams, GetSoftwarePackageResponse,
  CreateSoftwarePackageBody, CreateSoftwarePackageResponse,
  UpdateSoftwarePackageParams, UpdateSoftwarePackageBody, UpdateSoftwarePackageResponse,
  DeleteSoftwarePackageParams,
} from "@workspace/api-zod";
import { SoftwarePackageError, softwarePackagesWithLines, validateSoftwarePackage } from "../lib/software-packages";

const router: IRouter = Router();
function fail(res: Response, error: unknown) {
  if (error instanceof SoftwarePackageError) { res.status(error.status).json({ error: error.message }); return; }
  if (error instanceof Error && error.name === "ZodError") {
    res.status(400).json({ error: "Check the package name, System Type, configuration and positive whole-number quantities." }); return;
  }
  throw error;
}

router.get("/software-packages", async (req, res): Promise<void> => {
  try {
    const query = ListSoftwarePackagesQueryParams.parse(req.query);
    const packages = await db.select().from(softwarePackagesTable)
      .where(query.sc1 ? eq(softwarePackagesTable.sc1, query.sc1) : undefined)
      .orderBy(asc(softwarePackagesTable.name), asc(softwarePackagesTable.id));
    res.json(ListSoftwarePackagesResponse.parse(await softwarePackagesWithLines(packages)));
  } catch (error) { fail(res, error); }
});

router.get("/software-packages/:packageId", async (req, res): Promise<void> => {
  try {
    const { packageId } = GetSoftwarePackageParams.parse(req.params);
    const packages = await db.select().from(softwarePackagesTable).where(eq(softwarePackagesTable.id, packageId));
    if (!packages.length) throw new SoftwarePackageError(404, "Software package not found.");
    res.json(GetSoftwarePackageResponse.parse((await softwarePackagesWithLines(packages))[0]));
  } catch (error) { fail(res, error); }
});

router.post("/software-packages", requireAdmin, async (req, res): Promise<void> => {
  try {
    const input = await validateSoftwarePackage(CreateSoftwarePackageBody.parse(req.body));
    const result = await db.transaction(async (tx) => {
      const [pkg] = await tx.insert(softwarePackagesTable).values({ name: input.name, sc1: input.sc1 }).returning();
      await tx.insert(softwarePackageLinesTable).values(input.lines.map((line, position) => ({ ...line, position, packageId: pkg!.id })));
      return pkg!;
    });
    res.status(201).json(CreateSoftwarePackageResponse.parse((await softwarePackagesWithLines([result]))[0]));
  } catch (error) { fail(res, error); }
});

router.put("/software-packages/:packageId", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { packageId } = UpdateSoftwarePackageParams.parse(req.params);
    const input = await validateSoftwarePackage(UpdateSoftwarePackageBody.parse(req.body));
    const result = await db.transaction(async (tx) => {
      const [pkg] = await tx.update(softwarePackagesTable).set({ name: input.name, sc1: input.sc1, updatedAt: new Date() })
        .where(eq(softwarePackagesTable.id, packageId)).returning();
      if (!pkg) throw new SoftwarePackageError(404, "Software package not found.");
      await tx.delete(softwarePackageLinesTable).where(eq(softwarePackageLinesTable.packageId, packageId));
      await tx.insert(softwarePackageLinesTable).values(input.lines.map((line, position) => ({ ...line, position, packageId })));
      return pkg;
    });
    res.json(UpdateSoftwarePackageResponse.parse((await softwarePackagesWithLines([result]))[0]));
  } catch (error) { fail(res, error); }
});

router.delete("/software-packages/:packageId", requireAdmin, async (req, res): Promise<void> => {
  try {
    const { packageId } = DeleteSoftwarePackageParams.parse(req.params);
    const deleted = await db.delete(softwarePackagesTable).where(eq(softwarePackagesTable.id, packageId)).returning();
    if (!deleted.length) throw new SoftwarePackageError(404, "Software package not found.");
    res.status(204).end();
  } catch (error) { fail(res, error); }
});
export default router;
