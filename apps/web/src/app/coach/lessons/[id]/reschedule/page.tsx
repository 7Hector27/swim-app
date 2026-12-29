import type { Metadata } from "next";
import { todayLA, type LessonLocation } from "@swim-app/shared";
import { notFound, redirect } from "next/navigation";

import AccountInactiveScreen from "@/components/AccountInactiveScreen";
import CoachRescheduleContent from "@/content/CoachRescheduleContent";
import { requireAuth } from "@/lib/requireAuth";
import { fetchCoachLocations } from "@/lib/api/coachBooking";
import {
  fetchAvailabilityConfig,
  fetchPoolClosures,
  fetchPoolClosuresYearly,
} from "@/lib/api/coachAvailability";
import { fetchCoachFamilyHomePools } from "@/lib/api/coachHouseholds";
import { fetchCoachLesson } from "@/lib/api/lessons";

export const metadata: Metadata = {
  title: "Reschedule · Axiom Aquatics",
};

// Used when the config fetch fails. They only shape copy and how far the
// week arrows go; the server still checks every move against live config.
const DEFAULT_BOOKING_MAX_ADVANCE_WEEKS = 10;
const DEFAULT_BOOKING_MIN_ADVANCE_HOURS = 16;

interface PageProps {
  params: Promise<{ id: string }>;
}

export default async function CoachLessonReschedulePage({ params }: PageProps) {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  if (!auth) return <AccountInactiveScreen />;
  if (auth.profile.role !== "coach") redirect("/dashboard");

  // The coach-side reschedule picker needs the same shape as the parent
  // (shared pools + this family's home pools) but has to assemble it from
  // coach endpoints since GET /locations and GET /pool-closures are gated
  // by requireParent. Shared pools come from /coach/locations; the home
  // pools come from the household-scoped endpoint once the lesson is known.
  const [lessonResult, sharedPoolsResult, oneOffResult, yearlyResult, configResult] = await Promise.all([
    fetchCoachLesson(auth.accessToken, id),
    fetchCoachLocations(auth.accessToken),
    fetchPoolClosures(auth.accessToken),
    fetchPoolClosuresYearly(auth.accessToken),
    fetchAvailabilityConfig(auth.accessToken),
  ]);

  if (!lessonResult.ok) {
    if (lessonResult.status === 404) notFound();
    throw new Error(`Failed to load lesson (status ${lessonResult.status})`);
  }

  // Anonymized lessons (ADR 034) are terminal history — identity columns are
  // null, so the reschedule form has nothing to submit against. Render the
  // 404 page here rather than leaning on the client component's defensive
  // fallback to render an unsubmittable form. The parent-facing reschedule
  // page does the same; mirror its behavior on the coach side.
  if (lessonResult.lesson.anonymizedAt != null) {
    notFound();
  }

  // Write page — the reschedule form needs the pools list. Throw so the route
  // error boundary renders instead of a form that can't submit.
  if (!sharedPoolsResult.ok) {
    throw new Error(`Failed to load locations (${sharedPoolsResult.reason})`);
  }

  const householdId = lessonResult.lesson.householdId;
  const homePoolsResult = householdId
    ? await fetchCoachFamilyHomePools(auth.accessToken, householdId)
    : null;
  if (homePoolsResult !== null && "kind" in homePoolsResult && homePoolsResult.kind === "not_found") {
    notFound();
  }
  if (homePoolsResult !== null && "ok" in homePoolsResult && !homePoolsResult.ok) {
    throw new Error(`Failed to load home pools (${homePoolsResult.reason})`);
  }

  // Home pools that aren't approved can't take a moved lesson. The lesson's own
  // pool stays, so its time can still change there.
  const homePools: LessonLocation[] =
    homePoolsResult !== null && "ok" in homePoolsResult && homePoolsResult.ok
      ? homePoolsResult.data
          .filter(
            (pool) =>
              pool.isActive &&
              (pool.approvalStatus === "approved" || pool.id === lessonResult.lesson.locationId),
          )
          .map((pool) => ({
            id: pool.id,
            name: pool.name,
            address: pool.address,
            city: pool.city,
            state: pool.state,
            zip: pool.zip,
            isHomePool: pool.isHomePool,
            isActive: pool.isActive,
            priority: pool.priority,
            isDefaultHomePool: pool.isDefaultHomePool,
            approvalStatus: pool.approvalStatus,
            approvalReason: pool.approvalReason,
            driveTimeFailedAt: pool.driveTimeFailedAt,
          }))
      : [];

  // /coach/locations includes hidden pools, which can't take lessons.
  const sharedPools = sharedPoolsResult.data
    .filter((pool) => pool.isActive)
    .sort((first, second) => first.priority - second.priority);
  const locations: LessonLocation[] = [...homePools, ...sharedPools];

  if (lessonResult.lesson.status !== "pending" && lessonResult.lesson.status !== "approved") {
    redirect(`/coach/lessons/${id}`);
  }

  return (
    <CoachRescheduleContent
      lesson={lessonResult.lesson}
      locations={locations}
      oneOffClosures={oneOffResult.ok ? oneOffResult.data : []}
      yearlyClosures={yearlyResult.ok ? yearlyResult.data : []}
      bookingMaxAdvanceWeeks={
        configResult.ok ? configResult.data.bookingMaxAdvanceWeeks : DEFAULT_BOOKING_MAX_ADVANCE_WEEKS
      }
      bookingMinAdvanceHours={
        configResult.ok ? configResult.data.bookingMinAdvanceHours : DEFAULT_BOOKING_MIN_ADVANCE_HOURS
      }
      today={todayLA()}
    />
  );
}
