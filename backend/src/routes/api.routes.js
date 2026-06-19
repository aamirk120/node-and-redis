/**
 * Versioned (or namespaced) API surface — payment/order routes will mount here in
 * later phases. Keeping `/api/*` separate from `/health` avoids accidental coupling
 * of auth middleware onto infra probes.
 */

import { Router } from "express";

import * as apiMetaController from "../controllers/apiMeta.controller.js";
import { demoRouter } from "./demo.routes.js";

export const apiRouter = Router();

apiRouter.get("/meta", apiMetaController.getApiMeta);
apiRouter.use("/demo", demoRouter);
