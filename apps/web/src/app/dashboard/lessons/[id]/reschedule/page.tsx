import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";

import { isMissing, NOT_FOUND_TITLE } from "@/lib/notFoundTitle";
import { requireAuth } from "@/lib/requireAuth";
import { fetchHousehold } from "@/lib/api/households";
import {
  fetchLesson,
  fetchLocations,
  fetchParentPoolClosures,
  fetchParentPoolClosuresYearly,
} from "@/lib/api/lessons";
import RescheduleContent from "@/content/RescheduleContent";

interface Props {
  params: Promise<{ id: string }>;
}

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const [auth, { id }] = await Promise.all([requireAuth(), params]);
  // The same request the page makes, so it's only sent once.
  const result = auth ? await fetchLesson(auth.accessToken, id) : null;
  const isLessonMissing = result !== null && !result.ok && isMissing(result.status);
  return { title: isLessonMissing ? NOT_FOUND_TITLE : "Reschedule · Axiom Aquatics" };
}

export default async function ReschedulePage({ params }: Props) {
  const { id } = await params;
  const auth = await requireAuth();
  if (!auth) redirect("/login");
  const { accessToken } = auth;

  const [lessonResult, locationsResult, householdResult, oneOffResult, yearlyResult] =
    await Promise.all([
      fetchLesson(accessToken, id),
      fetchLocations(accessToken),
      fetchHousehold(accessToken),
      fetchParentPoolClosures(accessToken),
      fetchParentPoolClosuresYearly(accessToken),
    ]);

  if (!lessonResult.ok) {
    if (isMissing(lessonResult.status)) notFound();
    throw new Error(`Failed to load lesson (status ${lessonResult.status})`);
  }
  const lesson = lessonResult.lesson;

  // Write page — the reschedule form needs the pools list AND the viewer
  // flag (viewers can't reschedule). Throw on either load failure so the
  // route error boundary renders instead of a form the user can't submit
  // or a redirect that silently takes them back.
  if (!locationsResult.ok) {
    throw new Error(`Failed to load locations (${locationsResult.reason})`);
  }
  if (!householdResult.ok) {
    throw new Error(`Failed to load household (status ${householdResult.status})`);
  }

  // Fail-safe viewer check — same pattern as /dashboard, /dashboard/lessons/[id],
  // and the parent layout. Null household (unenrolled parent) must not render
  // the reschedule form; only a confirmed owner/manager role proceeds. The
  // API also enforces this via requireHouseholdRole("manager") on PATCH.
  const isViewer = !(
    householdResult.household?.myRole === "owner" ||
    householdResult.household?.myRole === "manager"
  );
  const lessonHasStarted = new Date() >= new Date(lesson.startsAt);

  // Waiting requests can only be canceled until the coach confirms them.
  if (isViewer || lessonHasStarted || lesson.status !== "approved") redirect(`/dashboard/lessons/${id}`);

  // Home pools the coach hasn't approved aren't offered. The lesson's own pool
  // stays, so its time can still change there.
  const selectableLocations = locationsResult.data.filter(
    (location) => location.approvalStatus === "approved" || location.id === lesson.locationId,
  );

  return (
    <div className="flex flex-col flex-1 bg-background">
      <RescheduleContent
        lesson={lesson}
        locations={selectableLocations}
        oneOffClosures={oneOffResult.ok ? oneOffResult.data : []}
        yearlyClosures={yearlyResult.ok ? yearlyResult.data : []}
      />
    </div>
  );
}
