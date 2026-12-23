"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";

import { redirectToPolicyUpdated } from "@/lib/policyAcceptanceRedirect";

import type {
  BalanceHistoryResponse,
  BalanceResponse,
  LessonDurationMinutes,
  PackageTier,
  SwimmerCount,
} from "@swim-app/shared";
import {
  LESSON_DURATION_MINUTES,
  LESSON_TOPUP_MAX_QUANTITY,
  LESSON_TOPUP_MIN_QUANTITY,
  PACKAGE_TIERS,
  lessonTypeLabel,
  packagePrice,
  priceForLesson,
} from "@swim-app/shared";

import BalanceCoverage from "@/components/BalanceCoverage";
import ContactBlock from "@/components/ContactBlock";

import {
  refreshBalanceAction,
  startLessonTopupAction,
  startPackageCheckoutAction,
} from "./actions";
import { formatDollars } from "@/lib/formatDollars";
import { HistoryRow } from "./HistoryRow";
import styles from "./AccountBalanceContent.module.css";
import { useCountUp } from "./useCountUp";

// 5-row preview + "View all transactions" link; the /account/balance/history
// page (ADR 036 Phase 8 Part B Stop 3 piece 7) handles pagination.
const HISTORY_PREVIEW_LIMIT = 5;

// Shared button press feedback: 160ms transform scale(0.97) with the
// strong ease-out curve. Honors reduced motion via motion-reduce.
const PRESS_BUTTON_CLASS =
  "transition-[transform,opacity] duration-150 [transition-timing-function:cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] motion-reduce:transform-none";

const PACKAGE_COPY: Record<PackageTier, { name: string; hours: number; discount: number }> = {
  cannonball: { name: "Cannonball", hours: 10, discount: 10 },
  deep_end: { name: "Deep End", hours: 20, discount: 20 },
};

interface AccountBalanceContentProps {
  balance: BalanceResponse | null;
  initialHistory: BalanceHistoryResponse | null;
  activeSwimmerCount: SwimmerCount;
  topupState: "success" | "cancelled" | null;
  // When the parent landed here via "Buy a package" from the booking
  // insufficient-balance modal, this is the relative path they should
  // return to after a successful checkout. Null when the balance page
  // was opened directly from the account nav.
  resumeBookingReturnTo: string | null;
}

export default function AccountBalanceContent({
  balance,
  initialHistory,
  activeSwimmerCount,
  topupState,
  resumeBookingReturnTo,
}: AccountBalanceContentProps) {
  const successReturnTo = resumeBookingReturnTo ?? "/account/balance";
  // Balance polling is lifted here so the success banner can dismiss
  // itself as soon as the server-authoritative balance moves off the
  // page-landing snapshot. Also surfaces current to BalanceCard.
  const [current, setCurrent] = useState(balance);
  const initialBalanceCentsRef = useRef<number>(balance?.balanceCents ?? 0);
  useEffect(() => {
    if (topupState !== "success") return;
    let cancelled = false;
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      try {
        const next = await refreshBalanceAction();
        if (!cancelled && next) setCurrent(next);
      } catch {
        // swallow — the refresh is best-effort
      }
      if (attempts >= 5) clearInterval(timer);
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [topupState]);
  const balanceUpdated =
    (current?.balanceCents ?? 0) !== initialBalanceCentsRef.current;

  return (
    <main className={`${styles.base} min-h-screen bg-background`}>
      <div className="mx-auto w-full max-w-[720px] px-4 py-8 tablet:py-12">
        <h1 className="text-text font-heading text-[2.125rem] tablet:text-[2.5rem] leading-tight mb-6">
          Balance
        </h1>

        {topupState ? (
          <TopupResultBanner
            state={topupState}
            balanceUpdated={balanceUpdated}
          />
        ) : null}

        {resumeBookingReturnTo ? (
          <div
            role="status"
            aria-live="polite"
            className="mb-6 rounded-card border border-divider-section bg-card text-text-on-section p-4"
          >
            <p className="font-body font-semibold">
              Add credit, then finish your booking.
            </p>
            <p className="font-body text-sm text-text-secondary-on-section mt-1">
              After checkout we&apos;ll bring you back to your pending lesson.
            </p>
          </div>
        ) : null}

        <BalanceCard balance={current} />

        <BuyLessonsSection
          defaultSwimmerCount={balance?.effectiveUsualGroupSize ?? activeSwimmerCount}
          allowFourKidLessons={balance?.allowFourKidLessons ?? false}
          alwaysChargeOneKidRate={balance?.alwaysChargeOneKidRate ?? false}
          successReturnTo={successReturnTo}
        />

        <PackagesSection
          effectiveGroup={balance?.effectiveUsualGroupSize ?? activeSwimmerCount}
          successReturnTo={successReturnTo}
        />

        <div className="mb-10">
          <ContactBlock prompt="Questions about pricing? Contact Coach Jason." />
        </div>

        <HistorySection initial={initialHistory} />
      </div>
    </main>
  );
}

// ── Toast / result banner ────────────────────────────────────────────────────

// Max lifetime of the success banner before it fades on its own. Balance
// polling usually settles in a couple of seconds, but we also honor this
// hard cap so a stuck webhook doesn't leave the toast lingering.
const SUCCESS_BANNER_MAX_MS = 30_000;
// Fade transition length. Dismiss animation is unmounted after the
// banner finishes fading — matches motion tokens elsewhere on the page.
const SUCCESS_BANNER_FADE_MS = 400;

function prefersReducedMotion(): boolean {
  if (typeof window === "undefined") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

function TopupResultBanner({
  state,
  balanceUpdated,
}: {
  state: "success" | "cancelled";
  balanceUpdated: boolean;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // visible = banner is in the DOM. fading = CSS opacity has been
  // flipped to 0 and we're waiting out the transition before unmount.
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Drop the ?topup marker from the URL on first mount so a refresh
  // doesn't resurrect the banner. The banner is rendered precisely
  // because topupState is non-null, which the server derives from the
  // URL — so unconditionally stripping the key is safe here. Uses
  // router.replace so the history entry doesn't grow by one.
  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("topup");
    const query = next.toString();
    router.replace(query.length > 0 ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
    // Mount-only; subsequent nav changes are not our concern.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startDismiss() {
    if (fading) return;
    const reduced = prefersReducedMotion();
    if (reduced) {
      setVisible(false);
      return;
    }
    setFading(true);
    fadeTimerRef.current = setTimeout(() => {
      setVisible(false);
    }, SUCCESS_BANNER_FADE_MS);
  }

  // Success-only: dismiss as soon as the authoritative balance moves,
  // or after the 30s hard cap. Cancelled stays until the user closes.
  useEffect(() => {
    if (state !== "success") return;
    maxTimerRef.current = setTimeout(startDismiss, SUCCESS_BANNER_MAX_MS);
    return () => {
      if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  useEffect(() => {
    if (state !== "success") return;
    if (balanceUpdated) startDismiss();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [balanceUpdated, state]);

  if (!visible) return null;

  const reduced = typeof window !== "undefined" && prefersReducedMotion();
  // Reduced-motion: keep the fade, drop the slide-up — same rule the
  // animate skill applies elsewhere in the codebase.
  const transitionStyle = reduced
    ? { transition: `opacity ${SUCCESS_BANNER_FADE_MS}ms ease-out` }
    : {
        transition: `opacity ${SUCCESS_BANNER_FADE_MS}ms cubic-bezier(0.23, 1, 0.32, 1), transform ${SUCCESS_BANNER_FADE_MS}ms cubic-bezier(0.23, 1, 0.32, 1)`,
      };
  const transform = reduced ? undefined : fading ? "translateY(-4px)" : "translateY(0)";

  if (state === "success") {
    return (
      <div
        role="status"
        aria-live="polite"
        data-testid="topup-success-banner"
        style={{ opacity: fading ? 0 : 1, transform, ...transitionStyle }}
        className="mb-6 rounded-card border border-divider-section bg-card text-text-on-section p-4 flex items-start gap-3"
      >
        <div className="flex-1 min-w-0">
          <p className="font-body font-semibold">Thanks. Your balance is refreshing.</p>
          <p className="font-body text-sm text-text-secondary-on-section mt-1">
            If it doesn&apos;t update in a moment, refresh the page.
          </p>
        </div>
        <button
          type="button"
          onClick={startDismiss}
          aria-label="Dismiss"
          data-testid="topup-banner-close"
          className="shrink-0 -mr-1 -mt-1 h-8 w-8 rounded-full text-text-secondary-on-section hover:bg-background/20 flex items-center justify-center text-lg leading-none"
        >
          ×
        </button>
      </div>
    );
  }
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ opacity: fading ? 0 : 1, transform, ...transitionStyle }}
      className="mb-6 rounded-card border border-border bg-surface-soft text-text p-4 flex items-start gap-3"
    >
      <div className="flex-1 min-w-0">
        <p className="font-body font-semibold">Checkout cancelled.</p>
        <p className="font-body text-sm text-text-secondary mt-1">
          Your balance is unchanged.
        </p>
      </div>
      <button
        type="button"
        onClick={startDismiss}
        aria-label="Dismiss"
        className="shrink-0 -mr-1 -mt-1 h-8 w-8 rounded-full text-text-secondary hover:bg-background flex items-center justify-center text-lg leading-none"
      >
        ×
      </button>
    </div>
  );
}

// ── Balance card ─────────────────────────────────────────────────────────────

function BalanceCard({ balance }: { balance: BalanceResponse | null }) {
  const targetCents = balance?.balanceCents ?? 0;
  // Count-up animates from the previously-displayed value to the new
  // target. Mount counts from 0; a mid-session top-up counts from the
  // old balance to the new one. useCountUp jumps straight to target
  // under prefers-reduced-motion.
  const balanceCents = useCountUp(targetCents, 900);

  return (
    <section className="rounded-card border-2 border-border bg-surface-soft p-6 tablet:p-8 mb-6 relative overflow-hidden">
      <div className="flex items-start justify-between gap-6">
        <div>
          <p className="font-body text-xs font-semibold uppercase tracking-wide text-text-secondary">
            Current balance
          </p>
          <p
            className="font-heading text-[2.5rem] tablet:text-[3.25rem] leading-none mt-2 text-heading"
            style={{ fontVariantNumeric: "tabular-nums" }}
          >
            {formatDollars(balanceCents)}
          </p>
        </div>
        <div
          aria-hidden="true"
          className="font-heading text-[2rem] text-accent leading-none opacity-70"
        >
          ✦
        </div>
      </div>
      {balance ? <BalanceCoverage balance={balance} /> : null}
    </section>
  );
}

// ── Buy single lessons ───────────────────────────────────────────────────────

function BuyLessonsSection({
  defaultSwimmerCount,
  allowFourKidLessons,
  alwaysChargeOneKidRate,
  successReturnTo,
}: {
  defaultSwimmerCount: SwimmerCount;
  allowFourKidLessons: boolean;
  alwaysChargeOneKidRate: boolean;
  successReturnTo: string;
}) {
  const [duration, setDuration] = useState<LessonDurationMinutes>(30);
  // ADR 043: when always_charge_one_kid_rate is on, the server collapses
  // top-ups to the 1-kid price regardless of swimmerCount — hide the
  // extra pills so the UI matches the charge. Otherwise cap the
  // swimmer options at the 4-kid gate.
  const swimmerOptions: SwimmerCount[] = alwaysChargeOneKidRate
    ? [1]
    : allowFourKidLessons
      ? [1, 2, 3, 4]
      : [1, 2, 3];
  const initialSwimmerCount: SwimmerCount = swimmerOptions.includes(defaultSwimmerCount)
    ? defaultSwimmerCount
    : (swimmerOptions[0] ?? 1);
  const [swimmerCount, setSwimmerCount] = useState<SwimmerCount>(initialSwimmerCount);
  const [quantity, setQuantity] = useState<number>(1);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  const perLessonCents = priceForLesson(duration, swimmerCount);
  const totalCents = perLessonCents * quantity;
  const totalHours = (duration * quantity) / 60;

  const nudgeTier: PackageTier | null =
    totalHours >= 20 ? "deep_end" : totalHours >= 10 ? "cannonball" : null;
  const nudge = nudgeTier
    ? (() => {
        const { priceCents, creditCents } = packagePrice(nudgeTier, swimmerCount);
        return {
          tier: nudgeTier,
          name: PACKAGE_COPY[nudgeTier].name,
          thresholdHours: PACKAGE_COPY[nudgeTier].hours,
          priceCents,
          creditCents,
        };
      })()
    : null;

  function handleQuantityChange(next: number) {
    if (!Number.isFinite(next)) return;
    const clamped = Math.min(
      LESSON_TOPUP_MAX_QUANTITY,
      Math.max(LESSON_TOPUP_MIN_QUANTITY, Math.round(next)),
    );
    setQuantity(clamped);
  }

  function handleBuy() {
    setError(null);
    startTransition(async () => {
      const result = await startLessonTopupAction(
        duration,
        swimmerCount,
        quantity,
        successReturnTo,
      );
      if (result.kind === "redirect") {
        window.location.href = result.url;
        return;
      }
      if (result.kind === "policy_acceptance_required") {
        redirectToPolicyUpdated();
        return;
      }
      setError(result.message);
    });
  }

  return (
    <section className="mb-6" aria-labelledby="buy-lessons-heading">
      <h2
        id="buy-lessons-heading"
        className="font-heading text-[1.5rem] tablet:text-[1.75rem] leading-tight mb-3 text-heading"
      >
        Buy lessons
      </h2>
      <div className="rounded-card border border-border bg-background p-5 tablet:p-6 flex flex-col gap-5">
        <SegmentPills
          label="Length"
          ariaLabel="Lesson length"
          options={LESSON_DURATION_MINUTES.map((minutes) => ({
            value: minutes,
            label: `${minutes} min`,
          }))}
          selected={duration}
          onChange={setDuration}
        />
        {swimmerOptions.length > 1 ? (
          <SegmentPills
            label="Swimmers"
            ariaLabel="Swimmer count"
            options={swimmerOptions.map((count) => ({
              value: count,
              label: count === 1 ? "private" : `${count}-kid`,
            }))}
            selected={swimmerCount}
            onChange={setSwimmerCount}
          />
        ) : null}

        <div>
          <label
            htmlFor="buy-lessons-quantity"
            className="font-body text-xs font-semibold uppercase tracking-wide text-text-secondary mb-2 block"
          >
            Lessons · {quantity} of {LESSON_TOPUP_MAX_QUANTITY}
          </label>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Decrease quantity"
              onClick={() => handleQuantityChange(quantity - 1)}
              disabled={quantity <= LESSON_TOPUP_MIN_QUANTITY}
              className={`min-h-[44px] min-w-[44px] rounded-full border border-border text-text font-body font-bold text-lg disabled:opacity-40 ${PRESS_BUTTON_CLASS}`}
            >
              −
            </button>
            <input
              id="buy-lessons-quantity"
              data-testid="buy-lessons-quantity"
              type="number"
              inputMode="numeric"
              min={LESSON_TOPUP_MIN_QUANTITY}
              max={LESSON_TOPUP_MAX_QUANTITY}
              value={quantity}
              onChange={(event) => handleQuantityChange(Number(event.target.value))}
              className="flex-1 min-w-0 min-h-[44px] rounded-button border border-border bg-background text-text font-body font-semibold text-base text-center focus:outline-none focus:ring-2 focus:ring-focus-ring"
              style={{ fontVariantNumeric: "tabular-nums" }}
            />
            <button
              type="button"
              aria-label="Increase quantity"
              onClick={() => handleQuantityChange(quantity + 1)}
              disabled={quantity >= LESSON_TOPUP_MAX_QUANTITY}
              className={`min-h-[44px] min-w-[44px] rounded-full border border-border text-text font-body font-bold text-lg disabled:opacity-40 ${PRESS_BUTTON_CLASS}`}
            >
              +
            </button>
          </div>
        </div>

        {/* Summary line + big Total block. The summary is the plain
            narrative ("6 × 60-minute 2-kid lessons"). Both the summary
            and the total update when any pill or the quantity moves —
            the dollar figure is keyed so the valuePulse re-fires. */}
        <div className="flex items-baseline justify-between gap-4 border-t border-border pt-4">
          <div className="min-w-0 flex-1">
            <p
              className="font-body text-xs font-semibold uppercase tracking-wide text-text-secondary"
            >
              Total
            </p>
            <p
              className="font-body text-sm text-text mt-1 leading-snug"
              data-testid="buy-lessons-total"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              {quantity} × {duration}-minute {lessonTypeLabel(swimmerCount)}{" "}
              {quantity === 1 ? "lesson" : "lessons"}
            </p>
          </div>
          <p
            className="font-heading text-[2rem] leading-none text-heading shrink-0"
            style={{ fontVariantNumeric: "tabular-nums", letterSpacing: "0.01em" }}
          >
            <span key={totalCents} className={styles.valuePulse}>
              {formatDollars(totalCents)}
            </span>
          </p>
        </div>

        {nudge !== null ? (
          <div
            key={nudge.tier}
            role="status"
            data-testid="buy-lessons-package-nudge"
            className={`${styles.nudgeEnter} rounded-card border border-accent/40 bg-surface-soft p-4`}
          >
            <p
              className="font-body text-sm text-text leading-snug"
              style={{ fontVariantNumeric: "tabular-nums" }}
            >
              Buying {nudge.thresholdHours}+ hours?{" "}
              <span className="font-bold text-text">{nudge.name}</span> gets you{" "}
              <span className="font-bold text-text">{formatDollars(nudge.creditCents)}</span> of credit for{" "}
              <span className="font-bold text-accent">{formatDollars(nudge.priceCents)}</span>.
            </p>
          </div>
        ) : null}

        <RefundPolicyLine />

        <button
          type="button"
          onClick={handleBuy}
          disabled={pending}
          data-testid="buy-lessons-submit"
          className={`w-full min-h-[52px] rounded-full bg-button-primary-background text-button-primary-text font-body font-bold text-base tracking-wide disabled:opacity-60 ${PRESS_BUTTON_CLASS}`}
        >
          {pending ? "Starting checkout…" : `Take your mark · ${formatDollars(totalCents)}`}
        </button>

        {error ? (
          <p role="alert" className="font-body text-sm text-danger">
            {error}
          </p>
        ) : null}
      </div>
    </section>
  );
}

// ── Packages section ─────────────────────────────────────────────────────────

function PackagesSection({
  effectiveGroup,
  successReturnTo,
}: {
  effectiveGroup: SwimmerCount;
  successReturnTo: string;
}) {
  const groupLabel = lessonTypeLabel(effectiveGroup);
  return (
    <section className="mb-6" aria-labelledby="packages-heading">
      <h2
        id="packages-heading"
        className="font-heading text-[1.5rem] tablet:text-[1.75rem] leading-tight mb-3 text-heading"
      >
        Packages
      </h2>
      <p className="font-body text-sm text-text-secondary mb-4">
        Buy credit in bulk, priced at your family&apos;s {groupLabel} rate. Credit never expires.
      </p>
      <div className="grid grid-cols-1 tablet:grid-cols-2 gap-4">
        {PACKAGE_TIERS.map((tier) => (
          <PackageCard
            key={tier}
            tier={tier}
            swimmerCount={effectiveGroup}
            successReturnTo={successReturnTo}
          />
        ))}
      </div>
    </section>
  );
}

function PackageCard({
  tier,
  swimmerCount,
  successReturnTo,
}: {
  tier: PackageTier;
  swimmerCount: SwimmerCount;
  successReturnTo: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const copy = PACKAGE_COPY[tier];
  const { priceCents, creditCents } = packagePrice(tier, swimmerCount);
  const groupLabel = lessonTypeLabel(swimmerCount);

  function handleBuy() {
    setError(null);
    startTransition(async () => {
      const result = await startPackageCheckoutAction(tier, swimmerCount, successReturnTo);
      if (result.kind === "redirect") {
        window.location.href = result.url;
        return;
      }
      if (result.kind === "policy_acceptance_required") {
        redirectToPolicyUpdated();
        return;
      }
      setError(result.message);
    });
  }

  return (
    <div className="rounded-card bg-section text-text-on-section border border-divider-section p-5 flex flex-col gap-4">
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-heading text-[1.5rem] leading-tight text-text-on-section">
          {copy.name}
        </h3>
        <span className="font-body text-[10px] font-bold uppercase tracking-[0.2em] text-accent-on-section">
          {copy.discount}% off
        </span>
      </div>
      <p
        className="font-body text-xs uppercase tracking-[0.15em] text-text-secondary-on-section"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        {copy.hours} hours · {groupLabel}
      </p>

      <div
        className="flex items-baseline gap-2 flex-wrap"
        style={{ fontVariantNumeric: "tabular-nums" }}
      >
        <span
          key={`price-${priceCents}`}
          className={`${styles.valuePulse} font-heading text-[1.875rem] leading-none text-text-on-section`}
        >
          {formatDollars(priceCents)}
        </span>
        <span
          key={`credit-${creditCents}`}
          className={`${styles.valuePulse} font-body text-xs text-text-secondary-on-section`}
        >
          → {formatDollars(creditCents)}
        </span>
      </div>

      <p className="font-body text-[11px] text-text-secondary-on-section">
        Payments and refunds are covered by our{" "}
        <a href="/refund-policy" className="text-accent-on-section underline">
          Payments &amp; Refund Policy
        </a>
        .
      </p>

      <button
        type="button"
        onClick={handleBuy}
        disabled={pending}
        className={`mt-auto w-full min-h-[44px] rounded-full bg-accent-on-section text-on-accent font-body font-bold text-sm tracking-wide disabled:opacity-60 ${PRESS_BUTTON_CLASS}`}
      >
        {pending ? "Starting checkout…" : `Buy ${copy.name}`}
      </button>

      {error ? (
        <p role="alert" className="font-body text-sm text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

// ── History section (preview) ────────────────────────────────────────────────

// ADR 036 Phase 8 Part B Stop 3 piece 7: the balance page shows at most
// 5 rows; anything more lives on the dedicated /account/balance/history
// page. "View all transactions" appears whenever the household has more
// than 5 entries — the first fetched page overflowed the cap, or the
// first page carries a non-null nextCursor (API page size is 20, so the
// cap is always hit before the cursor runs out).
function HistorySection({ initial }: { initial: BalanceHistoryResponse | null }) {
  const entries = initial?.entries ?? [];
  const preview = entries.slice(0, HISTORY_PREVIEW_LIMIT);
  const hasMore = entries.length > HISTORY_PREVIEW_LIMIT || (initial?.nextCursor ?? null) !== null;

  return (
    <section aria-labelledby="history-heading">
      <h2
        id="history-heading"
        className="font-heading text-[1.5rem] tablet:text-[1.75rem] leading-tight mb-3 text-heading"
      >
        Recent activity
      </h2>
      {preview.length === 0 ? (
        <p className="font-body text-sm text-text-secondary">
          Nothing yet. Add credit above to get started.
        </p>
      ) : (
        <ul className="rounded-card border border-border bg-background divide-y divide-border">
          {preview.map((entry) => (
            <HistoryRow key={entry.id} entry={entry} />
          ))}
        </ul>
      )}
      {hasMore ? (
        <Link
          href="/account/balance/history"
          data-testid="view-all-transactions"
          className="mt-4 inline-flex items-center justify-center w-full min-h-[44px] rounded-full border-2 border-button-outline text-button-outline font-body font-bold text-sm transition-opacity hover:opacity-80"
        >
          View all transactions
        </Link>
      ) : null}
    </section>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

function SegmentPills<T extends number>({
  label,
  ariaLabel,
  options,
  selected,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  options: Array<{ value: T; label: string }>;
  selected: T;
  onChange: (value: T) => void;
}) {
  return (
    <div>
      <p className="font-body text-xs font-semibold uppercase tracking-wide text-text-secondary mb-2">
        {label}
      </p>
      <div className="flex gap-2" role="radiogroup" aria-label={ariaLabel}>
        {options.map((option) => {
          const isSelected = option.value === selected;
          return (
            <button
              key={option.value}
              type="button"
              role="radio"
              aria-checked={isSelected}
              onClick={() => onChange(option.value)}
              className={`flex-1 min-h-[44px] rounded-full font-body font-semibold text-sm ${PRESS_BUTTON_CLASS} ${
                isSelected
                  ? "bg-accent text-on-accent"
                  : "border border-border text-text hover:bg-surface-soft"
              }`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function RefundPolicyLine() {
  return (
    <p className="font-body text-xs text-text-secondary text-center">
      Payments and refunds are covered by our{" "}
      <a href="/refund-policy" className="text-link underline hover:text-link-hover">
        Payments &amp; Refund Policy
      </a>
      .
    </p>
  );
}
