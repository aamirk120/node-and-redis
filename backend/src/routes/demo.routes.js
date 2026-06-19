/**
 * Demo routes — safe to remove once the full payments API covers the same behaviors.
 */

import { Router } from "express";

import * as demoController from "../controllers/demo.controller.js";
import { createIdempotencyMiddleware } from "../idempotency/idempotencyMiddleware.js";

export const demoRouter = Router();

const requireIdempotency = createIdempotencyMiddleware({ required: true });

demoRouter.post("/idempotent-echo", requireIdempotency, demoController.postIdempotentEcho);
