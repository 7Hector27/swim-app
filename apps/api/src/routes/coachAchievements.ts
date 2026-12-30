import { Router } from "express";
import { and, eq } from "drizzle-orm";
import { AchievementsResponseSchema, IdParamsSchema, type IdParams } from "@swim-app/shared";

import { db } from "../db/client";
import { isActiveSwimmer } from "../db/queries";
import { swimmers } from "../db/schema";
import { computeAchievements } from "../lib/achievements";
import { asyncHandler } from "../middleware/asyncHandler";
import { validate } from "../middleware/validate";

export const coachAchievementsRouter = Router();

// ── GET /coach/swimmers/:id/achievements ─────────────────────────────────────
// Coach-only. Mounted behind requireCoach in app.ts.

coachAchievementsRouter.get(
  "/:id/achievements",
  validate({ params: IdParamsSchema }),
  asyncHandler(async (req, res) => {
    const { id: swimmerId } = req.params as unknown as IdParams;

    const [swimmer] = await db
      .select({
        id: swimmers.id,
        firstName: swimmers.firstName,
        lastName: swimmers.lastName,
        birthDate: swimmers.birthDate,
        sex: swimmers.sex,
      })
      .from(swimmers)
      .where(and(isActiveSwimmer, eq(swimmers.id, swimmerId)))
      .limit(1);
    if (!swimmer) {
      res.status(404).json({ error: "Not found" });
      return;
    }

    const body = AchievementsResponseSchema.parse(await computeAchievements(swimmer));
    req.log.info(
      { swimmerId, earnedCount: body.earned.length },
      "swimmer achievements fetched",
    );
    res.json(body);
  }),
);
