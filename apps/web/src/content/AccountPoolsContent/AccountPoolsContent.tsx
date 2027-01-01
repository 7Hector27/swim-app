"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { HomePoolHideBlockedLesson, LessonLocation } from "@swim-app/shared";

import { sortHomePools } from "@/lib/homePools";

import { BlockedByLessonsDialog, DeletePoolDialog } from "./PoolDialogs";
import PoolCard from "./PoolCard";
import PoolForm from "./PoolForm";
import PoolsHero from "./PoolsHero";
import {
  createParentHomePoolAction,
  deleteParentHomePoolAction,
  patchParentHomePoolAction,
} from "./actions";
import {
  addedMessage,
  EMPTY_FORM,
  editedMessage,
  formOf,
  keptDefaultMessage,
  NOT_ROUTABLE_MESSAGE,
  validateNewPool,
  validatePoolEdit,
  type FieldErrors,
  type FormValues,
} from "./helpers";

interface Props {
  initialPools: LessonLocation[];
  isViewer?: boolean;
}

type ActiveModal =
  | { kind: "add" }
  | { kind: "edit"; pool: LessonLocation }
  | { kind: "delete"; pool: LessonLocation }
  | { kind: "blocked"; lessons: HomePoolHideBlockedLesson[] };

interface Notice {
  isError: boolean;
  lines: string[];
}

const POOL_GONE_MESSAGE = "This pool is no longer here.";

export default function AccountPoolsContent({ initialPools, isViewer = false }: Props) {
  const [pools, setPools] = useState<LessonLocation[]>(initialPools);
  const [modal, setModal] = useState<ActiveModal | null>(null);
  const [form, setForm] = useState<FormValues>(EMPTY_FORM);
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});
  const [notice, setNotice] = useState<Notice | null>(null);
  const [savingDefaultForId, setSavingDefaultForId] = useState<string | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);
  const addButtonRef = useRef<HTMLButtonElement>(null);
  const noticeRef = useRef<HTMLDivElement>(null);

  const canManage = !isViewer;
  const activePools = sortHomePools(pools.filter((pool) => pool.isActive));

  // A form or dialog closed: focus goes to the result if there is one, or back
  // to the button that opened it.
  useEffect(() => {
    if (modal !== null || openerRef.current === null) return;
    const opener = openerRef.current;
    openerRef.current = null;
    if (noticeRef.current) noticeRef.current.focus();
    else if (opener.isConnected) opener.focus();
    else addButtonRef.current?.focus();
  }, [modal]);

  // "Make default" goes away once it worked, and focus would go with it.
  useEffect(() => {
    if (notice !== null) noticeRef.current?.focus();
  }, [notice]);

  function openModal(nextModal: ActiveModal, nextForm: FormValues = EMPTY_FORM) {
    openerRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : document.body;
    setForm(nextForm);
    setFormError(null);
    setFieldErrors({});
    setNotice(null);
    setModal(nextModal);
  }

  function closeModal() {
    if (submitting) return;
    setModal(null);
  }

  function finish(lines: (string | null)[]) {
    setNotice({ isError: false, lines: lines.filter((line) => line !== null) });
    setModal(null);
  }

  function keepsOldDefault(savedPool: LessonLocation, wantedDefault: boolean): string | null {
    if (!wantedDefault || savedPool.isDefaultHomePool) return null;
    return keptDefaultMessage(activePools.find((pool) => pool.isDefaultHomePool)?.name);
  }

  // The family has one default, so a new one clears the old one.
  function putPool(savedPool: LessonLocation) {
    setPools((current) => {
      const others = current.map((pool) =>
        savedPool.isDefaultHomePool ? { ...pool, isDefaultHomePool: false } : pool,
      );
      return others.some((pool) => pool.id === savedPool.id)
        ? others.map((pool) => (pool.id === savedPool.id ? savedPool : pool))
        : [...others, savedPool];
    });
  }

  async function handleAddSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    const checked = validateNewPool(form);
    setFieldErrors(checked.errors);
    if (checked.body === null) return;
    setSubmitting(true);
    const result = await createParentHomePoolAction(checked.body);
    setSubmitting(false);
    if (result.kind === "ok") {
      const { pool, driveMinutesToNearestSharedPool } = result.data;
      putPool(pool);
      finish([
        addedMessage(pool, driveMinutesToNearestSharedPool),
        keepsOldDefault(pool, checked.body.isDefault),
      ]);
      return;
    }
    setFormError(result.kind === "not_routable" ? NOT_ROUTABLE_MESSAGE : result.message);
  }

  async function handleEditSubmit(
    event: React.FormEvent<HTMLFormElement>,
    pool: LessonLocation,
  ) {
    event.preventDefault();
    if (submitting) return;
    setFormError(null);
    const checked = validatePoolEdit(form, pool);
    setFieldErrors(checked.errors);
    if (checked.body === null) return;
    if (Object.keys(checked.body).length === 0) {
      setModal(null);
      return;
    }
    setSubmitting(true);
    const result = await patchParentHomePoolAction(pool.id, checked.body);
    setSubmitting(false);
    if (result.kind === "ok") {
      putPool(result.data);
      finish([
        editedMessage(result.data, checked.isAddressChange),
        keepsOldDefault(result.data, checked.body.isDefault === true),
      ]);
      return;
    }
    if (result.kind === "blocked_by_lessons") {
      setModal({ kind: "blocked", lessons: result.blocked.lessons });
      return;
    }
    if (result.kind === "not_routable") setFormError(NOT_ROUTABLE_MESSAGE);
    else setFormError(result.kind === "not_found" ? POOL_GONE_MESSAGE : result.message);
  }

  async function handleDeleteConfirm(pool: LessonLocation) {
    if (submitting) return;
    setFormError(null);
    setSubmitting(true);
    const result = await deleteParentHomePoolAction(pool.id);
    setSubmitting(false);
    if (result.kind === "ok") {
      setPools((current) => current.filter((row) => row.id !== pool.id));
      finish([`${pool.name} was deleted.`]);
      return;
    }
    if (result.kind === "blocked_by_lessons") {
      setModal({ kind: "blocked", lessons: result.blocked.lessons });
      return;
    }
    setFormError(result.kind === "not_found" ? POOL_GONE_MESSAGE : result.message);
  }

  async function handleSetDefault(pool: LessonLocation) {
    if (savingDefaultForId !== null) return;
    setNotice(null);
    setSavingDefaultForId(pool.id);
    const result = await patchParentHomePoolAction(pool.id, { isDefault: true });
    setSavingDefaultForId(null);
    if (result.kind === "ok" && result.data.isDefaultHomePool) {
      putPool(result.data);
      setNotice({ isError: false, lines: [`${pool.name} is now your default pool.`] });
      return;
    }
    setNotice({
      isError: true,
      lines: [
        result.kind === "error"
          ? result.message
          : `We couldn't make ${pool.name} your default. Refresh the page and try again.`,
      ],
    });
  }

  const formProps = {
    form,
    setForm,
    submitting,
    formError,
    fieldErrors,
    onCancel: closeModal,
  };

  return (
    <div className="flex flex-col flex-1">
      <PoolsHero />
      <main
        id="main-content"
        className="flex-1 bg-background pb-14 tablet:pb-24"
      >
        <div className="mx-auto max-w-[720px] px-page pt-1 flex flex-col gap-4">
          <InfoNote />
          {isViewer && (
            <p className="text-sm text-text-secondary" data-testid="account-pools-viewer-note">
              Only household owners and managers can add or change home pools.
            </p>
          )}

          {notice !== null && (
            <div
              ref={noticeRef}
              tabIndex={-1}
              role={notice.isError ? "alert" : "status"}
              className="rounded-card border border-border bg-surface-raised p-4 text-sm text-text wrap-anywhere scroll-mt-32 flex flex-col gap-1"
              data-testid="account-pools-created"
            >
              {notice.lines.map((line) => (
                <p key={line}>{line}</p>
              ))}
            </div>
          )}

          {activePools.length === 0 && modal?.kind !== "add" ? (
            <EmptyState
              canManage={canManage}
              buttonRef={addButtonRef}
              onAdd={() => openModal({ kind: "add" })}
            />
          ) : (
            <ul
              className="list-none m-0 p-0 flex flex-col gap-3.5"
              data-testid="account-pools-list"
            >
              {activePools.map((pool) => (
                <PoolCard
                  key={pool.id}
                  pool={pool}
                  canManage={canManage}
                  onEdit={() => openModal({ kind: "edit", pool }, formOf(pool))}
                  onDelete={() => openModal({ kind: "delete", pool })}
                  onMakeDefault={() => handleSetDefault(pool)}
                  savingDefault={savingDefaultForId === pool.id}
                  isLocked={modal !== null || savingDefaultForId !== null}
                >
                  {modal?.kind === "edit" && modal.pool.id === pool.id && (
                    <PoolForm
                      {...formProps}
                      title={`Edit ${pool.name}`}
                      submitLabel="Save changes"
                      onSubmit={(event) => handleEditSubmit(event, pool)}
                      testId="account-pools-edit-form"
                      hint="If you change the address, Coach Jason needs to approve the pool again before you can book there."
                    />
                  )}
                </PoolCard>
              ))}
            </ul>
          )}

          {modal?.kind === "add" && (
            <div className="rounded-card border border-border bg-surface-raised p-5">
              <PoolForm
                {...formProps}
                title="Add a home pool"
                submitLabel="Add pool"
                onSubmit={handleAddSubmit}
                testId="account-pools-form"
              />
            </div>
          )}

          {canManage &&
            activePools.length > 0 &&
            modal?.kind !== "add" &&
            modal?.kind !== "edit" && (
              <AddPoolCta
                buttonRef={addButtonRef}
                disabled={savingDefaultForId !== null}
                onClick={() => openModal({ kind: "add" })}
              />
            )}
        </div>
      </main>

      {modal?.kind === "delete" && (
        <DeletePoolDialog
          poolName={modal.pool.name}
          submitting={submitting}
          errorMessage={formError}
          onClose={closeModal}
          onConfirm={() => handleDeleteConfirm(modal.pool)}
        />
      )}

      {modal?.kind === "blocked" && (
        <BlockedByLessonsDialog lessons={modal.lessons} onClose={closeModal} />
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

function AddPoolCta({
  buttonRef,
  disabled,
  onClick,
}: {
  buttonRef: RefObject<HTMLButtonElement | null>;
  disabled: boolean;
  onClick: () => void;
}) {
  return (
    <button
      ref={buttonRef}
      type="button"
      onClick={onClick}
      disabled={disabled}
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

interface EmptyStateProps {
  canManage: boolean;
  buttonRef: RefObject<HTMLButtonElement | null>;
  onAdd: () => void;
}

function EmptyState({ canManage, buttonRef, onAdd }: EmptyStateProps) {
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
        {canManage
          ? "Have a pool at home? Add it and Coach Jason can teach there."
          : "Your family hasn't added a home pool."}
      </p>
      {canManage && (
        <button
          ref={buttonRef}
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
      )}
    </div>
  );
}
