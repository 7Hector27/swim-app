import {
  useCallback,
  useEffect,
  useId,
  useRef,
  useState,
  useTransition,
  type FormEvent,
  type MouseEvent,
  type SyntheticEvent,
} from "react";
import { useRouter } from "next/navigation";
import type { MeetListItem } from "@swim-app/shared";

import MeetDetailsFields from "@/components/MeetDetailsFields";
import {
  meetDetailsError,
  useMeetDetails,
} from "@/components/MeetDetailsFields/useMeetDetails";
import SwimmerPicker from "@/components/SwimmerPicker";
import { loadCutSets } from "@/lib/actions/cutSets";
import {
  loadMeetRoster,
  patchMeetHeader,
  replaceMeetEntries,
  type MeetRoster,
} from "@/lib/actions/meets";

import styles from "./EditMeetDialog.module.css";

export type EditableMeet = Pick<
  MeetListItem,
  | "id"
  | "name"
  | "startDate"
  | "endDate"
  | "course"
  | "standardSetId"
  | "standardSetName"
  | "swimCount"
  | "swimmerCount"
>;

interface EditMeetDialogProps {
  meet: EditableMeet;
  onClose: () => void;
  // Asks the page to swap this dialog for the delete confirmation.
  onDelete: () => void;
}

const BUTTON_CLASS =
  "inline-flex min-h-12 items-center justify-center rounded-button px-5 font-bold transition-transform duration-150 active:scale-[0.97] disabled:opacity-60";
const OUTLINE_CLASS = `${BUTTON_CLASS} border border-border text-text`;
const PRIMARY_CLASS = `${BUTTON_CLASS} bg-button-primary-background text-button-primary-text`;
const ICON_BUTTON_CLASS =
  "flex h-11 w-11 flex-none items-center justify-center rounded-full text-text transition-colors duration-150 hover:bg-surface-soft";
const HEADER_CLASS =
  "flex flex-none items-center gap-2 px-5 pt-3 pb-2 tablet:px-7 tablet:pt-6";
const SCROLL_CLASS =
  "min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-5 tablet:px-7";
const FOOTER_CLASS =
  "flex flex-none flex-wrap items-center justify-end gap-2 px-5 pt-2 pb-6 tablet:px-7";

function isSameSelection(
  left: ReadonlySet<string>,
  right: ReadonlySet<string>,
): boolean {
  return left.size === right.size && [...left].every((id) => right.has(id));
}

export default function EditMeetDialog({
  meet,
  onClose,
  onDelete,
}: EditMeetDialogProps) {
  const router = useRouter();
  const titleId = useId();
  const formId = useId();
  const dialogRef = useRef<HTMLDialogElement>(null);
  const changeSwimmersRef = useRef<HTMLButtonElement>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [isSaving, startSaving] = useTransition();
  const state = useMeetDetails(
    {
      name: meet.name,
      startDate: meet.startDate,
      endDate: meet.endDate,
      course: meet.course,
      standardSetId: meet.standardSetId,
    },
    [
      {
        id: meet.standardSetId,
        key: "",
        name: meet.standardSetName,
        validTo: null,
      },
    ],
    false,
  );
  const { addSets } = state;

  const [roster, setRoster] = useState<MeetRoster | null>(null);
  const [hasRosterFailed, setHasRosterFailed] = useState(false);
  // What will be saved, and the picks still open in the swimmers view.
  const [pickedIds, setPickedIds] = useState<ReadonlySet<string>>(new Set());
  const [draftIds, setDraftIds] = useState<ReadonlySet<string> | null>(null);
  const isPickingSwimmers = roster !== null && draftIds !== null;

  useEffect(() => {
    dialogRef.current?.showModal();
  }, []);

  useEffect(() => {
    let isCurrent = true;
    void loadCutSets(meet.startDate)
      .catch(() => null)
      .then((sets) => {
        if (isCurrent && sets !== null) addSets(sets);
      });
    return () => {
      isCurrent = false;
    };
  }, [addSets, meet.startDate]);

  const loadRoster = useCallback(async (): Promise<void> => {
    setHasRosterFailed(false);
    const loaded = await loadMeetRoster(meet.id).catch(() => null);
    setHasRosterFailed(loaded === null);
    if (loaded === null) return;
    setRoster(loaded);
    setPickedIds(new Set(loaded.rosterIds));
  }, [meet.id]);

  useEffect(() => {
    void loadRoster();
  }, [loadRoster]);

  function leaveSwimmers(nextPicked: ReadonlySet<string> | null): void {
    if (nextPicked !== null) setPickedIds(nextPicked);
    setDraftIds(null);
    // The button only exists again once the details view is back.
    requestAnimationFrame(() => changeSwimmersRef.current?.focus());
  }

  // Closing natively gives focus back to the button that opened the dialog, and
  // the close event then tells the page. Mid-save it stays open, so an error
  // is never missed.
  function requestClose(): void {
    if (!isSaving) dialogRef.current?.close();
  }

  // Escape in the swimmers view goes back one step instead of closing.
  function handleCancel(event: SyntheticEvent<HTMLDialogElement>): void {
    if (!isPickingSwimmers && !isSaving) return;
    event.preventDefault();
    if (isPickingSwimmers) leaveSwimmers(null);
  }

  // Only the backdrop reports the dialog itself as the target.
  function handleDialogClick(event: MouseEvent<HTMLDialogElement>): void {
    if (event.target === event.currentTarget) requestClose();
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const problem = meetDetailsError(state.details);
    setErrorMessage(problem);
    if (problem !== null) return;

    const { course, ...header } = state.details;
    startSaving(async () => {
      const saved = await patchMeetHeader(meet.id, {
        ...header,
        name: header.name.trim(),
        // The server refuses a course change on a meet with swims.
        ...(course !== meet.course && { course }),
      });
      if (saved.status === "error") {
        setErrorMessage(saved.message);
        return;
      }
      const hasRosterChanged =
        roster !== null &&
        !isSameSelection(pickedIds, new Set(roster.rosterIds));
      if (hasRosterChanged) {
        const replaced = await replaceMeetEntries(meet.id, [...pickedIds]);
        if (replaced.status === "error") {
          // The details above did save, so the page behind should show them.
          router.refresh();
          setErrorMessage(replaced.message);
          return;
        }
      }
      router.refresh();
      dialogRef.current?.close();
    });
  }

  const swimmerCount = roster === null ? meet.swimmerCount : pickedIds.size;

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      onCancel={handleCancel}
      onClose={onClose}
      onClick={handleDialogClick}
      className={`${styles.dialog} rounded-t-media border border-border bg-surface-raised text-text tablet:rounded-media`}
    >
      <div className={`${styles.body} flex flex-col`}>
        <span
          aria-hidden="true"
          className="mx-auto mt-2 h-1 w-10 flex-none rounded-full bg-border tablet:hidden"
        />
        {isPickingSwimmers ? (
          <>
            <header className={HEADER_CLASS}>
              <button
                type="button"
                aria-label="Back to meet details"
                autoFocus
                onClick={() => leaveSwimmers(null)}
                className={`${ICON_BUTTON_CLASS} -ml-3`}
              >
                <svg
                  width="8"
                  height="12"
                  viewBox="0 0 8 12"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M6.5 1l-5 5 5 5"
                    stroke="currentColor"
                    strokeWidth="2"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
              <h2 id={titleId} className="flex-1 text-2xl text-heading">
                Who&apos;s swimming
              </h2>
              <p
                aria-live="polite"
                className="flex-none text-sm font-bold text-accent"
              >
                {draftIds.size} picked
              </p>
            </header>
            <div className={SCROLL_CLASS}>
              <SwimmerPicker
                layout="dialog"
                swimmers={roster.swimmers}
                groups={roster.groups}
                startDate={state.details.startDate || meet.startDate}
                selectedIds={draftIds}
                lockedIds={new Set(roster.idsWithTimes)}
                firstIds={roster.rosterIds}
                onChange={setDraftIds}
              />
            </div>
            {roster.idsWithTimes.length > 0 && (
              <p className="mx-5 mb-2 flex-none rounded-xl bg-surface-soft px-3 py-2 text-xs text-text tablet:mx-7">
                Swimmers with times stay checked. To take one off, delete their
                swims on Enter times first.
              </p>
            )}
            <div className={FOOTER_CLASS}>
              <button
                type="button"
                onClick={() => leaveSwimmers(null)}
                className={OUTLINE_CLASS}
              >
                Back
              </button>
              <button
                type="button"
                onClick={() => leaveSwimmers(draftIds)}
                className={PRIMARY_CLASS}
              >
                Done
              </button>
            </div>
          </>
        ) : (
          <>
            <header className={HEADER_CLASS}>
              <h2 id={titleId} className="flex-1 text-2xl text-heading">
                Edit meet
              </h2>
              <button
                type="button"
                aria-label="Close"
                disabled={isSaving}
                onClick={requestClose}
                className={`${ICON_BUTTON_CLASS} -mr-3`}
              >
                <svg
                  width="12"
                  height="12"
                  viewBox="0 0 12 12"
                  fill="none"
                  aria-hidden="true"
                >
                  <path
                    d="M2 2l8 8M10 2l-8 8"
                    stroke="currentColor"
                    strokeWidth="1.75"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </header>
            <form id={formId} onSubmit={handleSubmit} className={SCROLL_CLASS}>
              {/* Locked while saving, so nothing typed mid-save is lost. */}
              <fieldset disabled={isSaving} className="contents">
                <MeetDetailsFields
                  state={state}
                  isCourseLocked={meet.swimCount > 0}
                />
                <div className="mt-3 flex min-h-14 items-center justify-between gap-3 rounded-xl bg-surface-soft px-3.5 py-2 text-sm">
                  <p className="min-w-0 text-text">
                    {hasRosterFailed ? (
                      "Couldn't load who's swimming."
                    ) : (
                      <>
                        Who&apos;s swimming:{" "}
                        <b>
                          {swimmerCount}{" "}
                          {swimmerCount === 1 ? "swimmer" : "swimmers"}
                        </b>
                      </>
                    )}
                  </p>
                  {hasRosterFailed ? (
                    <button
                      type="button"
                      onClick={() => void loadRoster()}
                      className="-mr-2 min-h-11 flex-none px-2 font-bold text-link"
                    >
                      Try again
                    </button>
                  ) : (
                    <button
                      ref={changeSwimmersRef}
                      type="button"
                      aria-label="Change who's swimming"
                      disabled={roster === null}
                      onClick={() => setDraftIds(pickedIds)}
                      className="-mr-2 min-h-11 flex-none px-2 font-bold text-link disabled:opacity-60"
                    >
                      Change
                    </button>
                  )}
                </div>
              </fieldset>
            </form>
            {errorMessage !== null && (
              <p
                role="alert"
                className="flex-none px-5 pb-2 text-sm font-semibold text-danger tablet:px-7"
              >
                {errorMessage}
              </p>
            )}
            <div className={FOOTER_CLASS}>
              <button
                type="button"
                disabled={isSaving}
                onClick={onDelete}
                className="mr-auto -ml-2 min-h-11 px-2 text-sm font-bold text-danger disabled:opacity-60"
              >
                Delete meet
              </button>
              <button
                type="button"
                disabled={isSaving}
                onClick={requestClose}
                className={OUTLINE_CLASS}
              >
                Cancel
              </button>
              <button
                type="submit"
                form={formId}
                disabled={isSaving}
                className={PRIMARY_CLASS}
              >
                {isSaving ? "Saving…" : "Save changes"}
              </button>
            </div>
          </>
        )}
      </div>
    </dialog>
  );
}
