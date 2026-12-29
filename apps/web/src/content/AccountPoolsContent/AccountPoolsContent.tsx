"use client";

import { useState } from "react";
import type {
  HomePoolHideBlockedBody,
  HomePoolHideBlockedLesson,
  LessonLocation,
} from "@swim-app/shared";

import PoolCard from "./PoolCard";
import PoolsHero from "./PoolsHero";
import {
  createParentHomePoolAction,
  deleteParentHomePoolAction,
  patchParentHomePoolAction,
} from "./actions";
import {
  EMPTY_FORM,
  formatLessonStart,
  trimForm,
  validateForm,
  type FormValues,
} from "./helpers";

interface Props {
  initialPools: LessonLocation[];
}

interface CreateOutcome {
  pool: LessonLocation;
  driveMinutesToNearestSharedPool: number | null;
  // Set when the family asked for a new default but an approved one stays
  // until the coach approves this pool.
  keptDefaultName: string | null;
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

  function keptDefaultNameFor(savedPool: LessonLocation, wantedDefault: boolean): string | null {
    if (!wantedDefault || savedPool.isDefaultHomePool) return null;
    return activePools.find((pool) => pool.isDefaultHomePool)?.name ?? null;
  }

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
      const newPool = result.data.pool;
      setPools((prev) => [
        ...prev.map((row) =>
          newPool.isDefaultHomePool ? { ...row, isDefaultHomePool: false } : row,
        ),
        newPool,
      ]);
      setLastCreated({
        pool: newPool,
        driveMinutesToNearestSharedPool: result.data.driveMinutesToNearestSharedPool,
        keptDefaultName: keptDefaultNameFor(newPool, trimmed.isDefault),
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
        keptDefaultName: keptDefaultNameFor(result.data, trimmed.isDefault),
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
      <PoolsHero />
      <main
        id="main-content"
        className="flex-1 bg-background pb-14 tablet:pb-24"
      >
        <div className="mx-auto max-w-[720px] px-page pt-1 flex flex-col gap-4">
          <InfoNote />

          {lastCreated && (
            <div
              role="status"
              aria-live="polite"
              className="rounded-card border border-border bg-surface-raised p-4 text-sm text-text"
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
              {lastCreated.keptDefaultName !== null && (
                <p className="mt-1">
                  <strong>{lastCreated.keptDefaultName}</strong> stays your default for now.
                  You can switch once Jason approves this pool.
                </p>
              )}
            </div>
          )}

          {activePools.length === 0 && modal?.kind !== "add" ? (
            <EmptyState onAdd={openAdd} />
          ) : (
            <ul
              className="list-none m-0 p-0 flex flex-col gap-3.5"
              data-testid="account-pools-list"
            >
              {activePools.map((pool) => (
                <PoolCard
                  key={pool.id}
                  pool={pool}
                  onEdit={() => openEdit(pool)}
                  onDelete={() => setModal({ kind: "delete", pool })}
                  onMakeDefault={() => handleSetDefault(pool)}
                  savingDefault={savingDefaultForId === pool.id}
                  anyDefaultSaving={savingDefaultForId !== null}
                />
              ))}
            </ul>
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

          {activePools.length > 0 && modal?.kind !== "add" && modal?.kind !== "edit" && (
            <AddPoolCta onClick={openAdd} />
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

function InfoNote() {
  return (
    <div className="flex gap-2.5 items-start rounded-card border border-border bg-surface-raised px-4 py-3.5 text-sm leading-relaxed text-text-secondary">
      <span className="flex-none text-accent flex mt-px" aria-hidden="true">
        <svg
          width="16"
          height="16"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <path d="M12 11v5M12 8h.01" />
        </svg>
      </span>
      <span>
        Coach Jason reviews every new pool. You can book lessons there once he
        approves it.
      </span>
    </div>
  );
}

function AddPoolCta({ onClick }: { onClick: () => void }) {
  return (
    <button
      type="button"
      onClick={onClick}
      data-testid="account-pools-add-open"
      className="w-full flex items-center justify-center gap-2 min-h-16 rounded-card border-2 border-dashed border-placeholder-border text-accent text-base font-bold transition-colors duration-150 hover:border-accent hover:bg-surface-soft active:scale-[0.99] motion-reduce:transform-none"
    >
      <svg
        aria-hidden="true"
        width="18"
        height="18"
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 5v14M5 12h14" />
      </svg>
      Add a home pool
    </button>
  );
}

function EmptyState({ onAdd }: { onAdd: () => void }) {
  return (
    <div
      className="rounded-card border border-border bg-surface-raised px-6 py-8 text-center flex flex-col items-center"
      data-testid="account-pools-empty"
    >
      <div
        aria-hidden="true"
        className="w-14 h-14 rounded-[16px] bg-surface-soft text-accent flex items-center justify-center"
      >
        <svg
          width="26"
          height="26"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M2 18c2 0 2-1.5 4-1.5S8 18 10 18s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />
          <path d="M2 13c2 0 2-1.5 4-1.5S8 13 10 13s2-1.5 4-1.5 2 1.5 4 1.5 2-1.5 4-1.5" />
          <path d="M8 11V5a2 2 0 0 1 4 0M16 11V5a2 2 0 0 0-4 0" />
        </svg>
      </div>
      <h2 className="mt-3 font-heading text-xl leading-tight text-heading">
        No home pools yet
      </h2>
      <p className="mt-1.5 text-sm leading-relaxed text-text-secondary max-w-sm">
        Have a pool at home? Add it and Coach Jason can teach there.
      </p>
      <button
        type="button"
        onClick={onAdd}
        data-testid="account-pools-empty-add"
        className="mt-4 inline-flex items-center gap-2 h-12 px-6 rounded-full bg-button-primary-background text-button-primary-text text-base font-bold transition-opacity duration-150 hover:opacity-90 active:scale-[0.97] motion-reduce:transform-none"
      >
        <svg
          aria-hidden="true"
          width="18"
          height="18"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <path d="M12 5v14M5 12h14" />
        </svg>
        Add a home pool
      </button>
    </div>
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
      className="rounded-card border border-border bg-surface-raised p-5 flex flex-col gap-3"
      noValidate
      data-testid={testId}
    >
      <h2 className="font-heading text-lg text-heading">{title}</h2>
      {hint && <p className="text-xs text-text-secondary">{hint}</p>}

      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-text-secondary">Pool name</span>
        <input
          type="text"
          value={form.name}
          onChange={(event) => setForm({ ...form, name: event.target.value })}
          disabled={submitting}
          className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:border-text disabled:opacity-60"
        />
      </label>

      <label className="flex flex-col gap-1">
        <span className="text-xs font-semibold text-text-secondary">Street address</span>
        <input
          type="text"
          value={form.address}
          onChange={(event) => setForm({ ...form, address: event.target.value })}
          disabled={submitting}
          className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:border-text disabled:opacity-60"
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
            className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:border-text disabled:opacity-60"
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
            className="h-11 rounded-button border border-border bg-background px-3 text-base text-text focus:border-text disabled:opacity-60"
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
          className="min-h-11 px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
        >
          Cancel
        </button>
        <button
          type="submit"
          disabled={submitting}
          data-testid="account-pools-submit"
          className="min-h-11 px-4 rounded-full bg-button-primary-background text-button-primary-text font-bold disabled:opacity-60"
        >
          {submitting ? "Saving\u2026" : submitLabel}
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
      <div className="w-full max-w-[480px] bg-surface-raised rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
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
            className="min-h-11 px-4 rounded-full border border-border text-text font-semibold disabled:opacity-60"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={onConfirm}
            disabled={submitting}
            data-testid="account-pools-delete-confirm"
            className="min-h-11 px-4 rounded-full border border-danger text-danger font-bold disabled:opacity-60"
          >
            {submitting ? "Deleting\u2026" : confirmLabel}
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
      <div className="w-full max-w-[480px] bg-surface-raised rounded-t-card tablet:rounded-card border border-border p-6 flex flex-col gap-4">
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
            className="min-h-11 px-4 rounded-full border border-border text-text font-semibold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
}
