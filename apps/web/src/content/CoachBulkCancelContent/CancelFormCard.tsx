"use client";

import type { ReactNode } from "react";
import type { LessonLocation } from "@swim-app/shared";
import { BULK_CANCEL_MESSAGE_MAX_LENGTH } from "@swim-app/shared";
import SegmentedControl from "@/components/SegmentedControl";
import TimeSelect from "@/components/TimeSelect";
import ToggleSwitch from "@/components/ToggleSwitch";
import DateField from "./DateField";
import RaisedCard from "./RaisedCard";
import {
  dateError,
  formatWindow,
  rangeForQuickRange,
  timeError,
  type BlockScope,
  type CancelForm,
  type QuickRange,
  type TimeMode,
} from "./helpers";
import { ChevronDownIcon, ClockIcon } from "./icons";

interface Props {
  form: CancelForm;
  today: string;
  namedPools: LessonLocation[];
  // What the block covers, or null when nothing gets blocked.
  blocked: string | null;
  onChange: (changes: Partial<CancelForm>) => void;
}

const QUICK_RANGES: { value: QuickRange; label: string }[] = [
  { value: "today", label: "Today" },
  { value: "tomorrow", label: "Tomorrow" },
  { value: "week", label: "This week" },
  { value: "custom", label: "Custom" },
];

const DATE_ERROR_ID = "bulk-cancel-date-error";
const TIME_ERROR_ID = "bulk-cancel-time-error";

const selectClass =
  "h-12 w-full cursor-pointer appearance-none rounded-xl border border-border bg-card-raised-bg pl-3.5 pr-10 text-[15px] font-semibold text-text transition-colors duration-150 hover:border-text-secondary focus:outline focus:outline-2 focus:outline-focus-ring";

// Recolors the shared control for a raised card: inset track, raised thumb.
const segmentedClass =
  "[&_legend]:font-bold [&_legend]:text-heading [&_[role=group]]:border-transparent [&_[role=group]]:bg-card-inset-bg [&_label:has(:checked)]:bg-card-raised-bg [&_label:has(:checked)]:text-heading";

const fullWidthSegmentedClass =
  "[&_[role=group]]:flex [&_[role=group]]:self-stretch [&_label]:flex-1";

export default function CancelFormCard({ form, today, namedPools, blocked, onChange }: Props) {
  const dateErrorText = dateError(form, today);
  const timeErrorText = timeError(form);

  function pickQuickRange(quickRange: QuickRange) {
    onChange({
      quickRange,
      ...(quickRange !== "custom" && rangeForQuickRange(quickRange, today)),
    });
  }

  // Moving one end past the other drags it along. Skipped for past dates,
  // which show up mid-typing while the year is incomplete.
  function changeStartDate(startDate: string) {
    onChange({
      quickRange: "custom",
      startDate,
      ...(startDate > form.endDate && { endDate: startDate }),
    });
  }

  function changeEndDate(endDate: string) {
    onChange({
      quickRange: "custom",
      endDate,
      ...(endDate >= today && endDate < form.startDate && { startDate: endDate }),
    });
  }

  return (
    <RaisedCard title="What to cancel">
      <div className="mt-2 flex flex-col gap-5">
        <div className="flex flex-col gap-3">
          <div role="group" aria-labelledby="bulk-cancel-when">
            <p
              id="bulk-cancel-when"
              className="text-xs font-bold uppercase tracking-[0.08em] text-text-secondary"
            >
              When
            </p>
            <div className="mt-1.5 flex flex-wrap gap-2">
              {QUICK_RANGES.map((option) => (
                <button
                  key={option.value}
                  type="button"
                  aria-pressed={form.quickRange === option.value}
                  onClick={() => pickQuickRange(option.value)}
                  className="min-h-11 rounded-full border border-border px-3.5 text-sm font-bold text-heading transition-[color,background-color,border-color,transform] duration-150 hover:border-text-secondary active:scale-[0.97] motion-reduce:transition-none focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus-ring aria-pressed:border-accent aria-pressed:bg-accent aria-pressed:text-on-accent"
                >
                  {option.label}
                </button>
              ))}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <DateField
              label="From"
              value={form.startDate}
              min={today}
              hasError={dateErrorText !== null}
              errorId={DATE_ERROR_ID}
              onChange={changeStartDate}
            />
            <DateField
              label="To"
              value={form.endDate}
              min={today}
              hasError={dateErrorText !== null}
              errorId={DATE_ERROR_ID}
              onChange={changeEndDate}
            />
          </div>
          {dateErrorText !== null && <FormError id={DATE_ERROR_ID}>{dateErrorText}</FormError>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="bulk-cancel-pool" className="text-sm font-bold text-heading">
            Pool
          </label>
          <SelectShell icon={<ChevronDownIcon />}>
            <select
              id="bulk-cancel-pool"
              value={form.locationId}
              onChange={(event) => onChange({ locationId: event.target.value })}
              className={selectClass}
            >
              <option value="">All pools</option>
              {namedPools.map((pool) => (
                <option key={pool.id} value={pool.id}>
                  {pool.name}
                </option>
              ))}
            </select>
          </SelectShell>
        </div>

        <div className="flex flex-col gap-2.5">
          <div className={`${segmentedClass} ${fullWidthSegmentedClass}`}>
            <SegmentedControl<TimeMode>
              name="bulk-cancel-time-mode"
              legend="Time"
              options={[
                { value: "all_day", label: "All day" },
                { value: "between", label: "Between" },
              ]}
              value={form.timeMode}
              onChange={(timeMode) => onChange({ timeMode })}
            />
          </div>
          {form.timeMode === "between" && (
            <div className="flex items-center gap-2.5">
              <label htmlFor="bulk-cancel-start-time" className="sr-only">
                Start time
              </label>
              <SelectShell icon={<ClockIcon />}>
                <TimeSelect
                  id="bulk-cancel-start-time"
                  value={form.startTime}
                  onChange={(startTime) => onChange({ startTime })}
                  className={selectClass}
                  ariaInvalid={timeErrorText !== null}
                  ariaDescribedBy={TIME_ERROR_ID}
                />
              </SelectShell>
              <span aria-hidden="true" className="text-sm text-text-secondary">
                to
              </span>
              <label htmlFor="bulk-cancel-end-time" className="sr-only">
                End time
              </label>
              <SelectShell icon={<ClockIcon />}>
                <TimeSelect
                  id="bulk-cancel-end-time"
                  value={form.endTime}
                  onChange={(endTime) => onChange({ endTime })}
                  className={selectClass}
                  ariaInvalid={timeErrorText !== null}
                  ariaDescribedBy={TIME_ERROR_ID}
                />
              </SelectShell>
            </div>
          )}
          {timeErrorText !== null && <FormError id={TIME_ERROR_ID}>{timeErrorText}</FormError>}
        </div>

        <div className="flex flex-col gap-1.5">
          <label htmlFor="bulk-cancel-message" className="text-sm font-bold text-heading">
            Message to families{" "}
            <span className="font-normal text-text-secondary">(optional)</span>
          </label>
          <textarea
            id="bulk-cancel-message"
            value={form.message}
            maxLength={BULK_CANCEL_MESSAGE_MAX_LENGTH}
            rows={3}
            aria-describedby="bulk-cancel-message-count"
            onChange={(event) => onChange({ message: event.target.value })}
            className="w-full resize-y rounded-xl border border-border bg-card-raised-bg px-3.5 py-3 text-base text-text transition-colors duration-150 hover:border-text-secondary focus:outline focus:outline-2 focus:outline-focus-ring tablet:text-[15px]"
          />
          <p
            id="bulk-cancel-message-count"
            className="text-right text-xs tabular-nums text-text-secondary"
          >
            {form.message.length} / {BULK_CANCEL_MESSAGE_MAX_LENGTH}
          </p>
        </div>

        <div className="flex flex-col gap-3 border-t border-border pt-4">
          <ToggleSwitch
            checked={form.blockRange}
            onChange={(blockRange) => onChange({ blockRange })}
            label="Block this time"
            description="Marks the time off so parents can't book back in."
          />
          {form.blockRange && form.timeMode === "between" && (
            <div className={segmentedClass}>
              <SegmentedControl<BlockScope>
                name="bulk-cancel-block-scope"
                legend="What to block"
                options={[
                  {
                    value: "window",
                    label:
                      timeErrorText === null
                        ? `Just ${formatWindow(form.startTime, form.endTime)}`
                        : "Just this time",
                  },
                  { value: "whole_day", label: "Whole day" },
                ]}
                value={form.blockScope}
                onChange={(blockScope) => onChange({ blockScope })}
              />
            </div>
          )}
          {blocked !== null && (
            <p className="self-start rounded-full bg-accent/10 px-2.5 py-1 text-xs font-bold text-accent">
              Blocks {blocked}
            </p>
          )}
        </div>
      </div>
    </RaisedCard>
  );
}

function SelectShell({ icon, children }: { icon: ReactNode; children: ReactNode }) {
  return (
    <span className="relative block min-w-0 flex-1">
      {children}
      <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-text-secondary">
        {icon}
      </span>
    </span>
  );
}

function FormError({ id, children }: { id: string; children: ReactNode }) {
  return (
    <p id={id} role="alert" className="text-sm text-danger">
      {children}
    </p>
  );
}
