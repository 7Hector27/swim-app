import { Router } from "express";
import { z } from "zod";
import {
  StandardsAdminGridQuerySchema,
  StandardsByAgeGroupQuerySchema,
  type StandardsAdminGridQuery,
  type StandardsByAgeGroupQuery,
} from "@swim-app/shared";

import {
  getStandardsAdminGrid,
  getStandardsByAgeGroup,
  listStandardsAdminSets,
} from "../lib/coachStandards";
import { asyncHandler } from "../middleware/asyncHandler";
import { validate } from "../middleware/validate";

// Optional YYYY-MM-DD filter. The new-meet picker passes it to restrict
// the list to sets valid on the meet's first day; the Cuts tab omits it
// to see every set regardless of validity window.
const StandardsAdminSetsQuerySchema = z.object({
  onDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
});

export const coachStandardsRouter = Router();

// All endpoints inherit requireCoach from the /coach mount in coach.ts. They
// are read-only: cuts come from the published standards (ADR 049).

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

// Every age group of a qualifying set, girls and boys.
coachStandardsRouter.get(
  "/standards/by-age-group",
  validate({ query: StandardsByAgeGroupQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as StandardsByAgeGroupQuery;
    const body = await getStandardsByAgeGroup(query);
    if (!body) {
      res.status(404).json({ error: "not_found" });
      return;
    }
    res.json(body);
  }),
);
