"use client";

import ErrorScreen from "@/components/ErrorScreen";

export default function CoachRouteError() {
  return <ErrorScreen detail="The server didn't respond as expected. Try again in a moment." />;
}
