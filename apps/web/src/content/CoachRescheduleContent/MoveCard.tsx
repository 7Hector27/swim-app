import Link from "next/link";

import PendingLabel from "@/components/PendingLabel";
import { formatDateShort, formatLessonTime, laDateOfIso } from "@/components/CoachTimePicker/helpers";
import BookingCard from "@/content/CoachBookLessonContent/BookingCard";
import DetailRows from "@/content/CoachBookLessonContent/DetailRows";
import type { WarningList } from "@/content/CoachBookLessonContent/SummaryCard";
import MoveWarnings from "./MoveWarnings";
import { moveButtonLabel } from "./helpers";

interface Props {
  lessonHref: string;
  fromStartsAt: string;
  // Null until a new time is picked.
  toStartsAt: string | null;
  swimmerNames: string[];
  poolName: string;
  durationMinutes: number;
  priceLabel: string;
  warnings: WarningList | null;
  errorMessage: string | null;
  isMoving: boolean;
  onMove: () => void;
  onOpenCancel: () => void;
}

const INSET = "min-w-0 flex-1 rounded-[14px] px-3.5 py-2.5";
const INSET_LABEL = "text-xs font-bold uppercase tracking-[0.08em]";

export default function MoveCard({
  lessonHref,
  fromStartsAt,
  toStartsAt,
  swimmerNames,
  poolName,
  durationMinutes,
  priceLabel,
  warnings,
  errorMessage,
  isMoving,
  onMove,
  onOpenCancel,
}: Props) {
  const isUnacknowledged =
    warnings !== null && warnings.keys.some((key) => !warnings.acknowledged[key]);
  const buttonLabel = moveButtonLabel(toStartsAt);

  return (
    <BookingCard labelledBy="move-heading" className="w-full desktop:w-[340px] desktop:flex-none">
      <h2 id="move-heading" className="text-[1.375rem] text-heading">
        The move
      </h2>
      <div className="mt-3 flex items-stretch gap-2.5">
        <div className={`${INSET} bg-card-inset-bg`} data-testid="move-from">
          <p className={`${INSET_LABEL} text-text-secondary`}>From</p>
          <s className="block">
            <span className="block text-base font-bold text-heading">
              {formatDateShort(laDateOfIso(fromStartsAt))}
            </span>
            <span className="block text-sm tabular-nums text-text-secondary">
              {formatLessonTime(fromStartsAt)}
            </span>
          </s>
        </div>
        <span className="flex flex-none items-center text-text-secondary">
          <ArrowIcon />
        </span>
        <div className={`${INSET} bg-accent/10`} data-testid="move-to" aria-live="polite">
          <p className={`${INSET_LABEL} text-accent`}>To</p>
          {toStartsAt === null ? (
            <p className="text-sm text-text-secondary">Not picked yet</p>
          ) : (
            <>
              <p className="text-base font-bold text-heading">
                {formatDateShort(laDateOfIso(toStartsAt))}
              </p>
              <p className="text-sm tabular-nums text-text-secondary">
                {formatLessonTime(toStartsAt)}
              </p>
            </>
          )}
        </div>
      </div>

      <div className="mt-3 border-t border-card-raised-border">
        <DetailRows
          rows={[
            {
              label: swimmerNames.length === 1 ? "Swimmer" : "Swimmers",
              value: swimmerNames.join(", "),
            },
            { label: "Pool", value: poolName },
            { label: "Length", value: `${durationMinutes} min` },
            { label: "Price", value: priceLabel },
          ]}
        />
      </div>

      {warnings !== null && <MoveWarnings warnings={warnings} />}
      {errorMessage !== null && (
        <p role="alert" className="mt-2 text-sm font-semibold text-danger">
          {errorMessage}
        </p>
      )}
      <button
        type="button"
        disabled={toStartsAt === null || isUnacknowledged || isMoving}
        onClick={onMove}
        className="mt-3 inline-flex min-h-[52px] w-full items-center justify-center rounded-button bg-button-primary-background px-5 text-base font-bold text-button-primary-text transition-[opacity,transform] duration-150 hover:opacity-90 active:scale-[0.97] disabled:opacity-50 disabled:active:scale-100 motion-reduce:transition-none"
      >
        <PendingLabel
          isPending={isMoving}
          label={warnings === null ? buttonLabel : `${buttonLabel} anyway`}
          pendingLabel="Moving…"
        />
      </button>
      <p className="mt-2.5 text-center text-xs text-text-secondary">
        The family gets an email with the new time.
      </p>

      <div className="mt-3 flex items-center justify-between gap-3 border-t border-card-raised-border pt-2">
        <Link
          href={lessonHref}
          className="inline-flex min-h-11 items-center text-sm font-bold text-heading transition-colors duration-150 hover:text-link"
        >
          Keep current time
        </Link>
        <button
          type="button"
          disabled={isMoving}
          onClick={onOpenCancel}
          className="min-h-11 text-sm font-bold text-danger hover:underline disabled:opacity-50"
        >
          Cancel lesson
        </button>
      </div>
    </BookingCard>
  );
}

function ArrowIcon() {
  return (
    <svg
      width="18"
      height="18"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2.25"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <path d="M5 12h14M13 6l6 6-6 6" />
    </svg>
  );
}
