"use client";

import Link from "next/link";
import { useState } from "react";
import type {
  HomePoolHideBlockedBody,
  HomePoolHideBlockedLesson,
  LessonLocation,
} from "@swim-app/shared";

import {
  createParentHomePoolAction,
  deleteParentHomePoolAction,
  patchParentHomePoolAction,
} from "./actions";

interface Props {
  initialPools: LessonLocation[];
}

interface FormValues {
  name: string;
  address: string;
  city: string;
  state: string;
  zip: string;
  isDefault: boolean;
}

const EMPTY_FORM: FormValues = {
  name: "",
  address: "",
  city: "",
  state: "CA",
  zip: "",
  isDefault: false,
};

interface CreateOutcome {
  pool: LessonLocation;
  driveMinutesToNearestSharedPool: number | null;
}

type ActiveModal =
  | { kind: "add" }
  | { kind: "edit"; pool: LessonLocation }
  | { kind: "delete"; pool: LessonLocation }
  | { kind: "blocked"; title: string; blocked: HomePoolHideBlockedBody };

export default function AccountPoolsContent({ initialPools }: Props) {
  const [pools, setPools] = useState<LessonLocation[]>(initialPools);
  const [modal, setModal] = useState<ActiveModal | null>(null);
  const [form, setForm] = useState<FormValues>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [lastCreated, setLastCreated] = useState<CreateOutcome | null>(null);
  const [savingDefaultForId, setSavingDefaultForId] = useState<string | null>(null);

  const activePools = pools.filter((pool) => pool.isActive);

  function openAdd() {
    setForm(EMPTY_FORM);
    setFormError(null);
    setLastCreated(null);
    setModal({ kind: "add" });
  }

  function openEdit(pool: LessonLocation) {
    setForm({
      name: pool.name,
      address: pool.address,
      city: pool.city,
      state: pool.state,
      zip: pool.zip,
      isDefault: pool.isDefaultHomePool,
    });
    setFormError(null);
    setModal({ kind: "edit", pool });
  }

  function closeModal() {
    if (submitting) return;
    setModal(null);
    setFormError(null);
  }

  async function handleAddSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = trimForm(form);
    const missing = validateForm(trimmed);
    if (missing !== null) {
      setFormError(missing);
      return;
    }
    setFormError(null);
    setSubmitting(true);
    const result = await createParentHomePoolAction(trimmed);
    setSubmitting(false);
    if (result.kind === "ok") {
      setPools((prev) => [...prev, result.data.pool]);
      setLastCreated({
        pool: result.data.pool,
        driveMinutesToNearestSharedPool: result.data.driveMinutesToNearestSharedPool,
      });
      setForm(EMPTY_FORM);
      setModal(null);
      return;
    }
    if (result.kind === "not_routable") {
      setFormError(
        "Google couldn't find a driving route to that address. Check the street, city, state, and zip.",
      );
      return;
    }
    setFormError(result.message);
  }

  async function handleEditSubmit(
    event: React.FormEvent<HTMLFormElement>,
    pool: LessonLocation,
  ) {
    event.preventDefault();
    if (submitting) return;
    const trimmed = trimForm(form);
    const missing = validateForm(trimmed);
    if (missing !== null) {
      setFormError(missing);
      return;
    }
    const addressChanged =
      trimmed.address !== pool.address ||
      trimmed.city !== pool.city ||
      trimmed.state !== pool.state ||
      trimmed.zip !== pool.zip;
    const nameChanged = trimmed.name !== pool.name;
    const defaultChanged = trimmed.isDefault !== pool.isDefaultHomePool;
    if (!addressChanged && !nameChanged && !defaultChanged) {
      setModal(null);
      return;
    }
    setFormError(null);
    setSubmitting(true);
    const result = await patchParentHomePoolAction(pool.id, {
      ...(nameChanged && { name: trimmed.name }),
      ...(addressChanged && {
        address: trimmed.address,
        city: trimmed.city,
        state: trimmed.state,
        zip: trimmed.zip,
      }),
      ...(defaultChanged && { isDefault: trimmed.isDefault }),
    });
    setSubmitting(false);
    if (result.kind === "ok") {
      setPools((prev) =>
        prev.map((row) => {
          if (row.id === result.data.id) return result.data;
          if (result.data.isDefaultHomePool && row.isDefaultHomePool && row.isActive) {
            return { ...row, isDefaultHomePool: false };
          }
          return row;
        }),
      );
      setLastCreated({
        pool: result.data,
        driveMinutesToNearestSharedPool: null,
      });
      setModal(null);
      return;
    }
    if (result.kind === "blocked_by_lessons") {
      setModal({
        kind: "blocked",
        title: "This pool has upcoming lessons",
        blocked: result.blocked,
      });
      return;
    }
    if (result.kind === "not_routable") {
      setFormError(
        "Google couldn't find a driving route to that address. Check the street, city, state, and zip.",
      );
      return;
    }
    if (result.kind === "not_found") {
      setFormError("This pool is no longer here.");
      return;
    }
    setFormError(result.message);
  }

  async function handleDeleteConfirm(pool: LessonLocation) {
    if (submitting) return;
    setFormError(null);
    setSubmitting(true);
    const result = await deleteParentHomePoolAction(pool.id);
    setSubmitting(false);
    if (result.kind === "ok") {
      setPools((prev) =>
        prev.map((row) =>
          row.id === pool.id
            ? { ...row, isActive: false, isDefaultHomePool: false }
            : row,
        ),
      );
      setModal(null);
      return;
    }
    if (result.kind === "blocked_by_lessons") {
      setModal({
        kind: "blocked",
        title: "This pool has upcoming lessons",
        blocked: result.blocked,
      });
      return;
    }
    if (result.kind === "not_found") {
      setFormError("This pool is no longer here.");
      return;
    }
    setFormError(result.message);
  }

  async function handleSetDefault(pool: LessonLocation) {
    if (savingDefaultForId !== null) return;
    setSavingDefaultForId(pool.id);
    const result = await patchParentHomePoolAction(pool.id, { isDefault: true });
    setSavingDefaultForId(null);
    if (result.kind !== "ok") return;
    setPools((prev) =>
      prev.map((row) => {
        if (row.id === result.data.id) return result.data;
        if (row.isDefaultHomePool && row.isActive) {
          return { ...row, isDefaultHomePool: false };
        }
        return row;
      }),
    );
  }

  return (
    <div className="flex flex-col flex-1">
      <main id="main-content" className="flex-1 px-page py-16">
        <div className="mx-auto max-w-content flex flex-col gap-6 desktop:gap-10">
          <div className="flex flex-col gap-2">
            <Link href="/account" className="text-sm text-link hover:text-link-hover">
              ← Account
            </Link>
            <h1 className="text-heading">Home pools</h1>
            <p className="text-sm text-text-secondary">
              Add a pool you can host lessons at. Pools close to a named pool
              go live right away. Pools farther away wait for Jason&apos;s approval.
            </p>
          </div>

          {lastCreated && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-card border border-border bg-surface-soft p-4 text-sm text-text"
              data-testid="account-pools-created"
            >
              {lastCreated.pool.approvalStatus === "approved" ? (
                <p>
                  <strong>{lastCreated.pool.name}</strong> is live.
                  {lastCreated.driveMinutesToNearestSharedPool !== null &&
                    ` About ${lastCreated.driveMinutesToNearestSharedPool} min from the nearest named pool.`}
                </p>
              ) : lastCreated.pool.driveTimeFailedAt !== null ? (
                <p>Thanks! Coach Jason will review this pool.</p>
              ) : (
                <p>
                  <strong>{lastCreated.pool.name}</strong> is pending Jason&apos;s
                  approval.
                  {lastCreated.driveMinutesToNearestSharedPool !== null &&
                    ` About ${lastCreated.driveMinutesToNearestSharedPool} min from the nearest named pool.`}{" "}
                  You&apos;ll get an email when it&apos;s decided.
                </p>
              )}
            </div>
          )}

          {activePools.length === 0 ? (
            <p className="text-text-secondary">
              No home pools yet. Add one to see it in your booking flow.
            </p>
          ) : (
            <ul
              className="flex flex-col divide-y divide-border rounded-card border border-border bg-background"
              data-testid="account-pools-list"
            >
              {activePools.map((pool) => (
                <li
                  key={pool.id}
                  className="flex flex-col gap-2 p-4"
                  data-testid="account-pools-row"
                >
                  <div className="flex items-start justify-between gap-3 flex-wrap">
                    <div className="min-w-0 flex-1">
                      <p className="text-base font-semibold text-text flex items-center gap-2 flex-wrap">
                        {pool.name}
                        {pool.isDefaultHomePool && (
                          <span className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-accent px-2 py-0.5 text-accent">
                            Default
                          </span>
                        )}
                        <StatusChip status={pool.approvalStatus} />
                      </p>
                      <p className="text-xs text-text-secondary">
                        {pool.address}, {pool.city}, {pool.state} {pool.zip}
                      </p>
                      {pool.approvalStatus === "rejected" &&
                        pool.approvalReason !== null && (
                          <p
                            className="text-xs text-text-secondary mt-1"
                            data-testid="account-pools-rejection-reason"
                          >
                            Reason: {pool.approvalReason}
                          </p>
                        )}
                    </div>
                    <div className="flex items-center gap-2 flex-wrap justify-end">
                      {pool.approvalStatus === "approved" &&
                        !pool.isDefaultHomePool && (
                          <button
                            type="button"
                            onClick={() => handleSetDefault(pool)}
                            disabled={savingDefaultForId !== null}
                            className="min-h-[36px] px-3 rounded-full border border-border text-text-secondary text-xs font-bold disabled:opacity-60"
                          >
                            {savingDefaultForId === pool.id ? "Saving…" : "Set as default"}
                          </button>
                        )}
                      <button
                        type="button"
                        onClick={() => openEdit(pool)}
                        data-testid="account-pools-edit"
                        className="min-h-[36px] px-3 rounded-full border border-border text-text-secondary text-xs font-bold"
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => setModal({ kind: "delete", pool })}
                        data-testid="account-pools-delete"
                        className="min-h-[36px] px-3 rounded-full border border-danger text-danger text-xs font-bold"
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
          )}

          {modal?.kind !== "add" && (
            <div>
              <button
                type="button"
                onClick={openAdd}
                data-testid="account-pools-add-open"
                className="inline-flex items-center justify-center h-12 px-6 rounded-button bg-button-primary-background text-button-primary-text font-bold text-sm transition-opacity duration-150 hover:opacity-90 active:scale-[0.97]"
              >
                Add a home pool
              </button>
            </div>
          )}

          {modal?.kind === "add" && (
            <PoolFormCard
              title="Add a home pool"
              submitLabel="Add pool"
              form={form}
              setForm={setForm}
              submitting={submitting}
              formError={formError}
              onCancel={closeModal}
              onSubmit={handleAddSubmit}
              testId="account-pools-form"
            />
          )}

          {modal?.kind === "edit" && (
            <PoolFormCard
              title="Edit home pool"
              submitLabel="Save changes"
              form={form}
              setForm={setForm}
              submitting={submitting}
              formError={formError}
              onCancel={closeModal}
              onSubmit={(event) => handleEditSubmit(event, modal.pool)}
              testId="account-pools-edit-form"
              hint="An address change will be re-checked with Jason's drive-time limit."
            />
          )}
        </div>
      </main>

      {modal?.kind === "delete" && (
        <ConfirmDialog
          title={`Delete ${modal.pool.name}?`}
          description="You won't be able to book new lessons here. Past lessons stay on your schedule."
          confirmLabel="Delete pool"
          submitting={submitting}
          errorMessage={formError}
          onCancel={closeModal}
          onConfirm={() => handleDeleteConfirm(modal.pool)}
        />
      )}

      {modal?.kind === "blocked" && (
        <BlockedByLessonsDialog
          title={modal.title}
          lessons={modal.blocked.lessons}
          onClose={closeModal}
        />
      )}
    </div>
  );
}

function StatusChip({ status }: { status: LessonLocation["approvalStatus"] }) {
  if (status === "approved") {
    return (
      <span
        className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-border px-2 py-0.5 text-text-secondary"
        data-testid="account-pools-approved-chip"
      >
        Approved
      </span>
    );
  }
  if (status === "pending") {
    return (
      <span
        className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-accent px-2 py-0.5 text-accent"
        data-testid="account-pools-pending-chip"
      >
        Pending Jason&apos;s approval
      </span>
    );
  }
  return (
    <span
      className="text-[10px] font-bold uppercase tracking-wider rounded-full border border-danger px-2 py-0.5 text-danger"
      data-testid="account-pools-rejected-chip"
    >
      Rejected
    </span>
  );
}

interface PoolFormCardProps {
  title: string;
  submitLabel: string;
  form: FormValues;
  setForm: (next: FormValues) => void;
  submitting: boolean;
  formError: string | null;
  onCancel: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
  testId: string;
  hint?: string;
}

function PoolFormCard({
  title,
  submitLabel,
  form,
  setForm,
  submitting,
  formError,
  onCancel,
  onSubmit,
  testId,
  hint,
}: PoolFormCardProps) {
  return (
    <form
      onSubmit={onSubmit}
      className="rounded-card border border-border bg-background p-5 flex flex-col gap-3"
      noValidate
      data-testid={testId}
    >
      <h2
        className="text-lg font-heading text-heading"
        style={{ fontVariationSettings: '"SOFT" 100, "WONK" 0' }}
      >
        {title}
      </h2>
      {hint && <p className="text-xs text-text-secondary">{hint}</p>}

      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-text-secondary">Pool name</span>
        <input
          type="text"
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          disabled={submitting}
          className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-text-secondary">Street address</span>
        <input
          type="text"
          value={form.address}
          onChange={(event) => setForm({ ...form, address: event.target.value })}
          disabled={submitting}
          className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
        />
      </label>

      <div className="flex flex-col gap-3 tablet:flex-row">
        <label className="flex flex-col gap-1 tablet:flex-1">
          <span className="text-xs font-semibold text-text-secondary">City</span>
          <input
            type="text"
            value={form.city}
            onChange={(event) => setForm({ ...form, city: event.target.value })}
            disabled={submitting}
            className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
          />
        </label>
        <label className="flex flex-col gap-1 tablet:w-24">
          <span className="text-xs font-semibold text-text-secondary">State</span>
          <input
            type="text"
            value={form.state}
            maxLength={2}
            onChange={(event) => setForm({ ...form, state: event.target.value })}
            disabled={submitting}
            className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60 uppercase"
          />
        </label>
        <label className="flex flex-col gap-1 tablet:w-32">
          <span className="text-xs font-semibold text-text-secondary">Zip</span>
          <input
            type="text"
            value={form.zip}
            onChange={(event) => setForm({ ...form, zip: event.target.value })}
            disabled={submitting}
            className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:outline-none focus:border-text disabled:opacity-60"
          />
        </label>
      </div>

      <label className="flex items-center gap-2 text-sm text-text">
        <input
          type="checkbox"
          checked={form.isDefault}
          onChange={(event) => setForm({ ...form, isDefault: event.target.checked })}
          disabled={submitting}
        />
        Make this my default home pool.
      </label>

      {formError !== null && (
        <p role="alert" className="text-sm text-danger">
          {formError}
        </p>
      )}

      <div className="flex gap-2 justify-end">
        <button
          type="button"
          onClick={onCancel}
          disabled={submitting}
          className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          data-testid="account-pools-submit"
          className="min-h-[44px] px-4 rounded-full bg-accent text-on-accent font-bold disabled:opacity-60"
        >
          {submitting ? "Saving…" : submitLabel}
        </button>
      </div>
    </form>
  );
}

interface ConfirmDialogProps {
  title: string;
  description: string;
  confirmLabel: string;
  submitting: boolean;
  errorMessage: string | null;
  onCancel: () => void;
  onConfirm: () => void;
}

function ConfirmDialog({
  title,
  description,
  confirmLabel,
  submitting,
  errorMessage,
  onCancel,
  onConfirm,
}: ConfirmDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-pools-confirm-title"
      data-testid="account-pools-delete-modal"
    >
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="account-pools-confirm-title"
          className="font-heading text-xl text-heading"
        >
          {title}
        </h2>
        <p className="text-sm text-text-secondary">{description}</p>
        {errorMessage !== null && (
          <p role="alert" className="text-sm text-danger">
            {errorMessage}
          </p>
        )}
        <div className="flex gap-2 justify-end">
          <button
            type="button"
            onClick={onCancel}
            disabled={submitting}
            className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            data-testid="account-pools-delete-confirm"
            className="min-h-[44px] px-4 rounded-full border border-danger text-danger font-bold disabled:opacity-60"
          >
            {submitting ? "Deleting…" : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

interface BlockedDialogProps {
  title: string;
  lessons: HomePoolHideBlockedLesson[];
  onClose: () => void;
}

function BlockedByLessonsDialog({ title, lessons, onClose }: BlockedDialogProps) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-end tablet:items-center justify-center bg-ink/60 p-0 tablet:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-pools-blocked-title"
      data-testid="account-pools-blocked-modal"
    >
      <div className="w-full max-w-[480px] bg-background rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
        <h2
          id="account-pools-blocked-title"
          className="font-heading text-xl text-heading"
        >
          {title}
        </h2>
        <p className="text-sm text-text-secondary">
          Reschedule or cancel these lessons first, or ask Coach Jason.
        </p>
        <ul className="flex flex-col divide-y divide-border border border-border rounded-card bg-surface-soft">
          {lessons.map((lesson) => (
            <li key={lesson.lessonId} className="flex flex-col gap-0.5 p-3">
              <p className="text-sm text-text font-semibold">
                {lesson.swimmerFirstNames.join(", ")}
              </p>
              <p className="text-xs text-text-secondary">
                {formatLessonStart(lesson.startsAt)}
              </p>
            </li>
          ))}
        </ul>
        <div className="flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-full border border-border text-text font-semibold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}

function formatLessonStart(iso: string): string {
  return new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Los_Angeles",
    weekday: "short",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(new Date(iso));
}

function trimForm(form: FormValues): FormValues {
  return {
    name: form.name.trim(),
    address: form.address.trim(),
    city: form.city.trim(),
    state: form.state.trim().toUpperCase(),
    zip: form.zip.trim(),
    isDefault: form.isDefault,
  };
}

function validateForm(form: FormValues): string | null {
  if (
    form.name.length === 0 ||
    form.address.length === 0 ||
    form.city.length === 0 ||
    form.state.length === 0 ||
    form.zip.length === 0
  ) {
    return "Fill in every field, please.";
  }
  return null;
}
