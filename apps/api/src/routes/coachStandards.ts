import { Router } from "express";
import { z } from "zod";
import type {
  PatchStandardCutBody,
  StandardsAdminGridQuery,
  StandardsAdminCutIdParams,
} from "@swim-app/shared";
import {
  PatchStandardCutBodySchema,
  StandardsAdminCutIdParamsSchema,
  StandardsAdminGridQuerySchema,
} from "@swim-app/shared";

// Optional YYYY-MM-DD filter. The new-meet picker passes it to restrict
// the list to sets valid on the meet's first day; the standards admin
// grid omits it to see every set regardless of validity window.
const StandardsAdminSetsQuerySchema = z.object({
  onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

import {
  getStandardCutAudit,
  getStandardsAdminGrid,
  listStandardsAdminSets,
  patchStandardCut,
  resetStandardCut,
} from "../lib/coachStandards";
import { asyncHandler } from "../middleware/asyncHandler";
import { validate } from "../middleware/validate";

export const coachStandardsRouter = Router();

// All endpoints inherit requireCoach from the /coach mount in coach.ts.

// List standards sets with their age groups, levels, and the courses that
// actually have at least one cut row. Single source of truth for
// `/coach/standards/sets`: the /coach/meets Cuts tab calls this without a
// filter to see every set; the new-meet picker passes `onDate` to narrow
// to sets valid on that date. A duplicate used to live in meets.ts and
// shadowed this one — see the stub there for why.
coachStandardsRouter.get(
  "/standards/sets",
  validate({ query: StandardsAdminSetsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as { onDate?: string };
    const body = await listStandardsAdminSets(query.onDate);
    res.json(body);
  }),
);

// Grid view for (set, course, age group, sex). The response is self-
// contained (echoes the set + age group) so a direct link renders without
// a second fetch.
coachStandardsRouter.get(
  "/standards",
  validate({ query: StandardsAdminGridQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as StandardsAdminGridQuery;
    const body = await getStandardsAdminGrid(query);
    if (!body) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json(body);
  }),
);

// Audit history for one cut. Powers the "edit history" drawer.
coachStandardsRouter.get(
  "/standards/:cutId/audit",
  validate({ params: StandardsAdminCutIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const params = req.params as unknown as StandardsAdminCutIdParams;
    const body = await getStandardCutAudit(params.cutId);
    if (!body) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json(body);
  }),
);

// Edit one cut. Validates positive time + the strictly-faster invariant
// (levels sets only). Returns the updated cell on success, or a 422
// `order_violation` with the neighbour that broke the invariant so the
// UI can render a clear error.
coachStandardsRouter.patch(
  "/standards/:cutId",
  validate({ params: StandardsAdminCutIdParamsSchema, body: PatchStandardCutBodySchema }),
  asyncHandler(async (req, res) => {
    const params = req.params as unknown as StandardsAdminCutIdParams;
    const body = req.body as PatchStandardCutBody;
    const result = await patchStandardCut({
      cutId: params.cutId,
      body,
      changedBy: req.profile.id,
    });
    if (result.kind === "not_found") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (result.kind === "order_violation") {
      res.status(422).json(result.body);
      return;
    }
    res.json(result.body);
  }),
);

// Reset to the "original" value (the earliest audit row's previous value).
// The reset is itself audited. Fails with `no_edits` when the cut has
// never been edited (nothing to reset to).
coachStandardsRouter.post(
  "/standards/:cutId/reset",
  validate({ params: StandardsAdminCutIdParamsSchema }),
  asyncHandler(async (req, res) => {
    const params = req.params as unknown as StandardsAdminCutIdParams;
    const result = await resetStandardCut({
      cutId: params.cutId,
      changedBy: req.profile.id,
    });
    if (result.kind === "not_found") {
      res.status(404).json({ error: "not_found" });
      return;
    }
    if (result.kind === "no_edits") {
      res.status(422).json({ error: "no_edits" });
      return;
    }
    if (result.kind === "order_violation") {
      res.status(422).json(result.body);
      return;
    }
    res.json(result.body);
  }),
);
