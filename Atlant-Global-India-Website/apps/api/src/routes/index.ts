import { Router, type IRouter } from "express";
import adminRouter from "./admin";
import careersRouter from "./careers";
import healthRouter from "./health";
import submissionRouter from "./submissions";
import websiteRouter from "./website";

const router: IRouter = Router();

router.use(healthRouter);
router.use(adminRouter);
router.use(careersRouter);
router.use(websiteRouter);
router.use(submissionRouter);

export default router;
