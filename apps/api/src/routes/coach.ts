import { Router } from "express";
import { requireUser } from "../middleware/requireUser";
import { requireCoach } from "../middleware/requireCoach";
import { cashRefundJobsRouter } from "./cashRefundJobs";
import { coachAchievementsRouter } from "./coachAchievements";
import { coachAlertsRouter } from "./coachAlerts";
import { coachAvailabilityRouter } from "./coachAvailability";
import { coachBatchesRouter } from "./coachBatches";
import { coachBulkCancelRouter } from "./coachBulkCancel";
import { coachCalendarRouter } from "./coachCalendar";
import { coachEvaluationsToFinishRouter } from "./coachEvaluationsToFinish";
import { coachHomePoolsRouter } from "./coachHomePools";
import { coachHouseholdsRouter } from "./coachHouseholds";
import { coachLessonsRouter } from "./coachLessons";
import { coachStatsRouter } from "./coachStats";
import { coachSwimmersRouter } from "./coachSwimmers";
import { evaluationsRouter, ratingsRouter, coachCategoriesRouter, coachScreensRouter, sessionsRouter } from "./evaluations";
import { coachDraftsRouter, draftsRouter } from "./drafts";
import { meetsRouter } from "./meets";
import { coachLeaderboardRouter } from "./coachLeaderboard";
import { coachStandardsRouter } from "./coachStandards";
import { coachTimesBoardRouter } from "./coachTimesBoard";
import { validate } from "../middleware/validate";

export const coachRouter = Router();

// Auth runs exactly once for all /coach/* requests.
coachRouter.use(requireUser, requireCoach);

coachRouter.get("/ping", validate({}), (_req, res) => {
  res.json({ pong: true });
});

coachRouter.use(cashRefundJobsRouter);
coachRouter.use(coachAlertsRouter);
coachRouter.use(coachAvailabilityRouter);
coachRouter.use(coachBatchesRouter);
coachRouter.use(coachCalendarRouter);
// Bulk-cancel endpoints live under /coach/lessons/bulk-cancel. Mount before
// coachLessonsRouter so the specific path matches first.
coachRouter.use(coachBulkCancelRouter);
// coachHouseholdsRouter owns /coach/households/balances + per-id balance
// views. Mount it before coachLessonsRouter (which hosts GET
// /coach/households search) so the specific /balances suffix matches first.
coachRouter.use(coachHouseholdsRouter);
// coachHomePoolsRouter hosts /coach/households/:id/home-pools (ADR 040).
// Mount before coachLessonsRouter so the home-pool path doesn't collide
// with the generic /coach/households/:id/... paths that lessons router owns.
coachRouter.use(coachHomePoolsRouter);
// coachEvaluationsToFinishRouter owns the dashboard "Evaluations to
// finish" list + the skip / undo-skip actions on lesson_swimmers rows.
// Mount before coachLessonsRouter so the /coach/lessons/:lessonId/
// swimmers/:swimmerId/... skip paths match this router first.
coachRouter.use(coachEvaluationsToFinishRouter);
coachRouter.use(coachLessonsRouter);
coachRouter.use(coachStatsRouter);
coachRouter.use(coachCategoriesRouter);
coachRouter.use(coachScreensRouter);
// meetsRouter and coachLeaderboardRouter have no inline auth guards; they rely on the requireCoach applied above.
coachRouter.use(meetsRouter);
coachRouter.use(coachLeaderboardRouter);
coachRouter.use(coachTimesBoardRouter);
coachRouter.use(coachStandardsRouter);
coachRouter.use("/swimmers", coachSwimmersRouter);
coachRouter.use("/swimmers", evaluationsRouter);
coachRouter.use("/swimmers", coachDraftsRouter);
coachRouter.use("/swimmers", coachAchievementsRouter);
coachRouter.use("/drafts", draftsRouter);
coachRouter.use("/ratings", ratingsRouter);
coachRouter.use("/sessions", sessionsRouter);
