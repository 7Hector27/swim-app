"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import type { MeetGroup, StandardSetSummary } from "@swim-app/shared";

import BackLink from "@/components/BackLink";
import CoachPageHeader from "@/components/CoachPageHeader";
import MeetDetailsFields from "@/components/MeetDetailsFields";
import {
  meetDetailsError,
  pickDefaultSetId,
  useMeetDetails,
} from "@/components/MeetDetailsFields/useMeetDetails";
import SwimmerPicker from "@/components/SwimmerPicker";
import type { PickerSwimmer } from "@/components/SwimmerPicker/helpers";

import { createMeetWithEntries } from "./actions";

interface CoachNewMeetContentProps {
  swimmers: PickerSwimmer[];
  groups: MeetGroup[];
  // The cut sets valid today, the form's starting date.
  standardSets: StandardSetSummary[];
  todayIso: string;
}

type NextStep = "enter-times" | "later";

const BUTTON_CLASS =
  "inline-flex min-h-12 items-center justify-center rounded-button px-6 font-bold transition-transform duration-150 active:scale-[0.97] disabled:opacity-60";

export default function CoachNewMeetContent({
  swimmers,
  groups,
  standardSets,
  todayIso,
}: CoachNewMeetContentProps) {
  const router = useRouter();
  const state = useMeetDetails(
    {
      name: "",
      startDate: todayIso,
      endDate: todayIso,
      course: "scy",
      standardSetId: pickDefaultSetId(standardSets),
    },
    standardSets,
    true,
  );
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [nextStep, setNextStep] = useState<NextStep>("enter-times");
  const [isSaving, startSaving] = useTransition();

  function save(next: NextStep): void {
    const problem = meetDetailsError(state.details);
    setErrorMessage(problem);
    if (problem !== null) return;

    setNextStep(next);
    startSaving(async () => {
      const result = await createMeetWithEntries({
        ...state.details,
        name: state.details.name.trim(),
        entries: [...selectedIds],
      });
      if (result.status === "error") {
        setErrorMessage(result.message);
        return;
      }
      router.push(
        next === "enter-times" ? `/coach/meets/${result.meetId}/enter` : "/coach/meets",
      );
    });
  }

  return (
    <main id="main-content" className="flex-1 pb-tab-safe">
      <CoachPageHeader
        backLink={<BackLink href="/coach/meets">Meets</BackLink>}
        title="New meet"
        meta="Set up the meet and pick who's swimming."
      />
      <form
        onSubmit={(event) => {
          event.preventDefault();
          save("enter-times");
        }}
        className="mx-auto max-w-content px-page pt-4 pb-16 tablet:pb-24"
      >
        <div className="grid items-start gap-4 desktop:grid-cols-2 desktop:gap-6">
          <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-7">
            <h2 className="mb-4 text-2xl text-heading">Meet details</h2>
            <MeetDetailsFields state={state} />
          </section>
          <section className="rounded-card border border-border bg-surface-raised p-5 tablet:p-7">
            <div className="mb-1 flex items-baseline justify-between gap-3">
              <h2 className="text-2xl text-heading">Who&apos;s swimming</h2>
              <p aria-live="polite" className="flex-none text-sm font-bold text-accent">
                {selectedIds.size} picked
              </p>
            </div>
            <SwimmerPicker
              swimmers={swimmers}
              groups={groups}
              startDate={state.details.startDate || todayIso}
              selectedIds={selectedIds}
              onChange={setSelectedIds}
            />
          </section>
        </div>

        {errorMessage !== null && (
          <p role="alert" className="mt-5 text-sm font-semibold text-danger tablet:text-right">
            {errorMessage}
          </p>
        )}
        <div className="mt-5 flex flex-col gap-2.5 tablet:flex-row-reverse">
          <button
            type="submit"
            disabled={isSaving}
            className={`${BUTTON_CLASS} bg-button-primary-background text-button-primary-text`}
          >
            {isSaving && nextStep === "enter-times" ? "Creating…" : "Create and enter times"}
          </button>
          <button
            type="button"
            disabled={isSaving}
            onClick={() => save("later")}
            className={`${BUTTON_CLASS} border border-border bg-surface-raised text-text`}
          >
            {isSaving && nextStep === "later" ? "Saving…" : "Save, add times later"}
          </button>
        </div>
      </form>
    </main>
  );
}
