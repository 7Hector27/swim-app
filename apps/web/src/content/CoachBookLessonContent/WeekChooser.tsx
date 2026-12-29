"use client";

import { useState } from "react";
import type { LessonDurationMinutes } from "@swim-app/shared";

import DayTiles from "@/components/CoachTimePicker/DayTiles";
import TimeButtons from "@/components/CoachTimePicker/TimeButtons";
import {
  defaultDayOfWeek,
  laDateOfIso,
  openStarts,
} from "@/components/CoachTimePicker/helpers";
import { useWeekAvailability } from "@/components/CoachTimePicker/useWeekAvailability";
import InlineError from "@/components/InlineError";
import { mondayOf } from "@/lib/calendarDate";
import { fetchCoachRangeAction } from "./actions";

interface Props {
  // The start the weekly rule asked for. Its week is the one shown.
  ruleStartsAt: string;
  locationId: string | null;
  durationMinutes: LessonDurationMinutes;
  onPick: (startsAt: string) => void;
}

// Open times in one flagged week, for "Other time" and "Other day".
export default function WeekChooser({
  ruleStartsAt,
  locationId,
  durationMinutes,
  onPick,
}: Props) {
  const ruleDate = laDateOfIso(ruleStartsAt);
  const [chosenDate, setChosenDate] = useState(ruleDate);
  const { week, isLoading, hasError, retry } = useWeekAvailability({
    monday: mondayOf(ruleDate),
    locationId,
    durationMinutes,
    lastDate: null,
    fetchWeek: fetchCoachRangeAction,
    refreshToken: 0,
  });

  if (hasError) {
    return <InlineError message="Couldn't load that week." onRetry={retry} />;
  }
  if (isLoading || week === null) {
    return (
      <p role="status" className="py-4 text-sm text-text-secondary">
        Loading that week…
      </p>
    );
  }

  const chosenDay = week.days.find((day) => day.date === chosenDate) ?? null;
  const activeDate =
    openStarts(chosenDay).length > 0 ? chosenDate : defaultDayOfWeek(week);
  const starts = openStarts(week.days.find((day) => day.date === activeDate) ?? null);

  return (
    <div className="flex flex-col gap-3">
      <DayTiles days={week.days} selectedDate={activeDate} onSelectDay={setChosenDate} />
      {starts.length > 0 ? (
        <TimeButtons
          starts={starts}
          selectedStarts={[]}
          durationMinutes={durationMinutes}
          onPick={onPick}
        />
      ) : (
        <p className="text-sm text-text-secondary">Nothing open this week. Skip it instead.</p>
      )}
    </div>
  );
}
