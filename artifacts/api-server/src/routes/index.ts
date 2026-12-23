import { Router, type IRouter } from "express";
import healthRouter from "./health";
import authRouter from "./auth";
import { requireSignIn } from "../middlewares/auth";
import partsRouter from "./parts";
import templatesRouter from "./templates";
import softwarePackagesRouter from "./software-packages";
import partPlacementsRouter from "./part-placements";
import partImagesRouter from "./part-images";
import proposalsRouter from "./proposals";
import opportunitiesRouter from "./opportunities";
import etoRequestsRouter from "./eto-requests";
import salesGroupsRouter from "./sales-groups";
import foOrdersRouter from "./fo-orders";
import etoSummariesRouter from "./eto-summaries";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
// Everything below needs a signed-in user (Microsoft + Admin Console).
router.use(requireSignIn);
router.use(partImagesRouter);
router.use(proposalsRouter);
router.use(opportunitiesRouter);
router.use(etoRequestsRouter);
router.use(salesGroupsRouter);
router.use(foOrdersRouter);
router.use(etoSummariesRouter);
router.use(partsRouter);
router.use(templatesRouter);
router.use(softwarePackagesRouter);
router.use(partPlacementsRouter);

export default router;
