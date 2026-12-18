import { Router } from "express";
import type { CoachTimesBoardQuery, CoachTimesBoardResponse } from "@swim-app/shared";
import { CoachTimesBoardQuerySchema } from "@swim-app/shared";

import { computeCoachTimesBoard } from "../lib/coachTimesBoard";
import { asyncHandler } from "../middleware/asyncHandler";
import { validate } from "../middleware/validate";

export const coachTimesBoardRouter = Router();

// GET /coach/times-board — one-shot payload for the Times & cuts board
// (mock 1). All ranking + cut logic runs server-side so the client never
// sees a birthDate.
coachTimesBoardRouter.get(
  "/times-board",
  validate({ query: CoachTimesBoardQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as CoachTimesBoardQuery;
    const body: CoachTimesBoardResponse = await computeCoachTimesBoard(query);
    res.json(body);
  }),
);
