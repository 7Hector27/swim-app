"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useTransition, type KeyboardEvent } from "react";

import SessionErrorText from "@/components/SessionErrorText";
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
  isParentBookableLength,
  lessonTypeLabel,
  packagePrice,
  priceForLesson,
  shortestAllowedLength,
} from "@swim-app/shared";

import { CoverageToggle } from "@/components/BalanceCoverage";
import { DayGroup, groupByLaDay } from "@/components/BalanceHistory";
import ContactBlock from "@/components/ContactBlock";

import {
  refreshBalanceAction,
  startLessonTopupAction,
  startPackageCheckoutAction,
} from "./actions";
import { formatDollars } from "@/lib/formatDollars";
import { nextRadioIndex } from "@/lib/radioGroupKeys";
import BalanceHero from "./BalanceHero";
import styles from "./AccountBalanceContent.module.css";

// 5-row preview + "View all transactions" link; the /account/balance/history
// page (ADR 036 Phase 8 Part B Stop 3 piece 7) handles pagination.
const HISTORY_PREVIEW_LIMIT = 5;
// Threshold used to hide the coverage slim card when there's nothing to
// cover. Mirrors MIN_LESSON_PRICE_CENTS inside BalanceCoverage.
const MIN_LESSON_PRICE_CENTS = 6_000;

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
  topupState: "success" | "cancelled" | null;
  resumeBookingReturnTo: string | null;
}

export default function AccountBalanceContent({
  balance,
  initialHistory,
  topupState,
  resumeBookingReturnTo,
}: AccountBalanceContentProps) {
  const router = useRouter();
  const successReturnTo = resumeBookingReturnTo ?? "/account/balance";
  // Kept from the first render: the banner takes ?topup out of the address,
  // which re-renders this page without the prop.
  const [topupResult] = useState(topupState);
  const [current, setCurrent] = useState(balance);
  const initialBalanceCentsRef = useRef<number | null>(balance?.balanceCents ?? null);
  useEffect(() => {
    if (topupResult !== "success") return;
    let cancelled = false;
    let attempts = 0;
    const timer = setInterval(async () => {
      attempts += 1;
      try {
        const next = await refreshBalanceAction();
        if (!cancelled && next) {
          setCurrent(next);
          // The page loaded without a balance: this is the first one we know,
          // so it can't tell us whether the credit has arrived.
          initialBalanceCentsRef.current ??= next.balanceCents;
          if (next.balanceCents !== initialBalanceCentsRef.current) {
            clearInterval(timer);
            // Brings the new transactions into Recent activity.
            router.refresh();
          }
        }
      } catch {
        // swallow — the refresh is best-effort
      }
      if (attempts >= 5) clearInterval(timer);
    }, 2000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [topupResult, router]);
  const balanceUpdated =
    current !== null && current.balanceCents !== initialBalanceCentsRef.current;

  const showCoverageCard =
    current !== null && current.balanceCents >= MIN_LESSON_PRICE_CENTS;

  return (
    <main className={`${styles.base} flex flex-col flex-1 bg-background`}>
      <BalanceHero balance={current} />

      <div className="mx-auto w-full max-w-[720px] px-page pt-1 pb-14 flex flex-col gap-6">
        {topupResult ? (
          <TopupResultBanner state={topupResult} balanceUpdated={balanceUpdated} />
        ) : null}

        {resumeBookingReturnTo ? (
          <div
            role="status"
            aria-live="polite"
            className="rounded-card border border-border bg-surface-raised text-text p-4"
          >
            <p className="font-body font-semibold">
              Add credit, then finish your booking.
            </p>
            <p className="font-body text-sm text-text-secondary mt-1">
              After checkout we&apos;ll bring you back to your pending lesson.
            </p>
          </div>
        ) : null}

        {showCoverageCard ? (
          <CoverageToggle
            slimCard
            balanceCents={current.balanceCents}
            effectiveGroup={current.effectiveUsualGroupSize}
            allowFourKidLessons={current.allowFourKidLessons}
          />
        ) : null}

        {balance === null ? (
          <BalanceUnavailable />
        ) : (
          <>
            <BuyLessonsSection
              defaultSwimmerCount={balance.effectiveUsualGroupSize}
              allowFourKidLessons={balance.allowFourKidLessons}
              alwaysChargeOneKidRate={balance.alwaysChargeOneKidRate}
              successReturnTo={successReturnTo}
            />

            <PackagesSection
              effectiveGroup={balance.effectiveUsualGroupSize}
              successReturnTo={successReturnTo}
            />
          </>
        )}

        <HistorySection initial={initialHistory} />
      </div>
    </main>
  );
}

// Without the balance we also don't know this family's rates, so there is
// nothing safe to offer for sale.
function BalanceUnavailable() {
  return (
    <section className="rounded-card border border-border bg-surface-raised p-6">
      <h2 className="m-0 font-heading text-2xl leading-tight text-heading">
        We couldn&apos;t load your balance.
      </h2>
      <p className="mt-1 font-body text-sm text-text-secondary">
        Your credit is safe. Refresh the page to try again.
      </p>
    </section>
  );
}

// ── Toast / result banner ────────────────────────────────────────────────────

const SUCCESS_BANNER_MAX_MS = 30_000;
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
  const [visible, setVisible] = useState(true);
  const [fading, setFading] = useState(false);
  const fadeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const maxTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const next = new URLSearchParams(searchParams.toString());
    next.delete("topup");
    const query = next.toString();
    router.replace(query.length > 0 ? `${pathname}?${query}` : pathname, {
      scroll: false,
    });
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

  useEffect(() => {
    if (state !== "success") return;
    maxTimerRef.current = setTimeout(startDismiss, SUCCESS_BANNER_MAX_MS);
    return () => {
      if (maxTimerRef.current) clearTimeout(maxTimerRef.current);
      if (fadeTimerRef.current) clearTimeout(fadeTimerRef.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state]);
  if (!visible) return null;

  const reduced = typeof window !== "undefined" && prefersReducedMotion();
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
        className="rounded-card border border-border bg-surface-raised text-text p-4 flex items-start gap-3"
      >
        <div className="flex-1 min-w-0">
          <p className="font-body font-semibold">Thanks for your payment.</p>
          <p className="font-body text-sm text-text-secondary mt-1">
            {balanceUpdated
              ? "Your new credit is on your balance."
              : "New credit can take a moment to show. If you don't see it, refresh the page."}
          </p>
        </div>
        <button
          type="button"
          onClick={startDismiss}
          aria-label="Dismiss"
          data-testid="topup-banner-close"
          className="shrink-0 -mr-2 -mt-2 min-h-11 min-w-11 rounded-full text-text-secondary hover:bg-background flex items-center justify-center text-lg leading-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
        >
          <span aria-hidden="true">&times;</span>
        </button>
      </div>
    );
  }
  return (
    <div
      role="status"
      aria-live="polite"
      style={{ opacity: fading ? 0 : 1, transform, ...transitionStyle }}
      className="rounded-card border border-border bg-surface-soft text-text p-4 flex items-start gap-3"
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
        className="shrink-0 -mr-2 -mt-2 min-h-11 min-w-11 rounded-full text-text-secondary hover:bg-background flex items-center justify-center text-lg leading-none focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring"
      >
        <span aria-hidden="true">&times;</span>
      </button>
    </div>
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
  // ADR 043: when always_charge_one_kid_rate is on, the server collapses
  // top-ups to the 1-kid price regardless of swimmerCount — hide the
  // extra pills so the UI matches the charge. Otherwise cap at the
  // 4-kid gate.
  const swimmerOptions: SwimmerCount[] = alwaysChargeOneKidRate
    ? [1]
    : allowFourKidLessons
      ? [1, 2, 3, 4]
      : [1, 2, 3];
  const initialSwimmerCount: SwimmerCount = swimmerOptions.includes(defaultSwimmerCount)
    ? defaultSwimmerCount
    : (swimmerOptions[0] ?? 1);
  const [swimmerCount, setSwimmerCount] = useState<SwimmerCount>(initialSwimmerCount);
  const [duration, setDuration] = useState<LessonDurationMinutes>(() =>
    shortestAllowedLength(initialSwimmerCount),
  );
  const [quantity, setQuantity] = useState<number>(1);
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const quantityLabelId = useId();

  const perLessonCents = priceForLesson(duration, swimmerCount);
  const totalCents = perLessonCents * quantity;

  function handleSwimmerChange(next: SwimmerCount) {
    setSwimmerCount(next);
    if (!isParentBookableLength(duration, next)) {
      setDuration(shortestAllowedLength(next));
    }
  }

  function handleQuantityChange(next: number) {
    setQuantity(
      Math.min(LESSON_TOPUP_MAX_QUANTITY, Math.max(LESSON_TOPUP_MIN_QUANTITY, next)),
    );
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

  const groupLabel = lessonTypeLabel(swimmerCount);
  const quantityWord = quantity === 1 ? "lesson" : "lessons";
  const buttonLabel = `Buy ${quantity} ${quantityWord} \u00B7 ${formatDollars(totalCents)}`;

  return (
    <section aria-labelledby="buy-lessons-heading">
      <div className="rounded-card border border-border bg-surface-raised p-6">
        <h2
          id="buy-lessons-heading"
          className="m-0 font-heading text-2xl leading-tight text-heading"
        >
          Buy lessons
        </h2>
        <p className="mt-1 font-body text-sm text-text-secondary">
          Pick a length and group size. Credit goes straight to your balance.
        </p>

        <div className="mt-5 flex flex-col gap-5">
          <SegmentPills
            label="Length"
            ariaLabel="Lesson length"
            options={LESSON_DURATION_MINUTES.map((minutes) => ({
              value: minutes,
              label: `${minutes} min`,
              disabled: !isParentBookableLength(minutes, swimmerCount),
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
                label: count === 1 ? "Private" : `${count} kids`,
              }))}
              selected={swimmerCount}
              onChange={handleSwimmerChange}
            />
          ) : null}

          <div role="group" aria-labelledby={quantityLabelId}>
            <div className="flex items-baseline justify-between">
              <span
                id={quantityLabelId}
                className="font-body text-sm font-bold text-heading"
              >
                How many lessons
              </span>
              <span className="font-body text-[13px] text-text-secondary">
                Up to {LESSON_TOPUP_MAX_QUANTITY}
              </span>
            </div>
            <div className="mt-2 flex items-center gap-2.5">
              {/* Minus is muted at the minimum (quantity === 1); the
                  mock brightens it to heading color once the parent
                  bumps above 1. Plus is always heading-coloured until
                  the +20 ceiling flips it to the same muted treatment. */}
              <button
                type="button"
                aria-label="Decrease quantity"
                onClick={() => handleQuantityChange(quantity - 1)}
                disabled={quantity <= LESSON_TOPUP_MIN_QUANTITY}
                className={`h-12 w-12 rounded-full border font-body font-bold text-xl flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                  quantity > LESSON_TOPUP_MIN_QUANTITY
                    ? "border-heading text-heading"
                    : "border-border text-text-secondary"
                } ${PRESS_BUTTON_CLASS}`}
              >
                <span aria-hidden="true">&minus;</span>
              </button>
              <div
                data-testid="buy-lessons-quantity-display"
                role="status"
                className="flex-1 h-12 rounded-full bg-surface-soft flex items-center justify-center font-heading text-[22px] leading-none text-heading tabular-nums"
              >
                {quantity}
              </div>
              <button
                type="button"
                aria-label="Increase quantity"
                onClick={() => handleQuantityChange(quantity + 1)}
                disabled={quantity >= LESSON_TOPUP_MAX_QUANTITY}
                className={`h-12 w-12 rounded-full border font-body font-bold text-xl flex items-center justify-center focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${
                  quantity < LESSON_TOPUP_MAX_QUANTITY
                    ? "border-heading text-heading"
                    : "border-border text-text-secondary"
                } ${PRESS_BUTTON_CLASS}`}
              >
                +
              </button>
            </div>
          </div>

          <div className="flex items-end justify-between gap-3 border-t border-border pt-4">
            <div className="min-w-0 flex-1">
              <p className="font-body text-xs font-extrabold tracking-[0.06em] uppercase text-text-secondary">
                TOTAL
              </p>
              <p
                className="mt-1 font-body text-sm text-text leading-snug tabular-nums"
                data-testid="buy-lessons-total"
              >
                {quantity} &times; {duration}-minute {groupLabel}{" "}
                {quantityWord}
              </p>
            </div>
            <p
              className="font-heading text-[34px] leading-none text-heading shrink-0 tabular-nums"
              style={{ letterSpacing: "0.01em" }}
            >
              <span key={totalCents} className={styles.valuePulse}>
                {formatDollars(totalCents)}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={handleBuy}
            disabled={pending}
            data-testid="buy-lessons-submit"
            className={`w-full min-h-[54px] rounded-full bg-accent text-on-accent font-body font-bold text-base tracking-wide disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${PRESS_BUTTON_CLASS}`}
          >
            <span key={buttonLabel} className={styles.valuePulse}>
              {pending ? "Starting checkout\u2026" : buttonLabel}
            </span>
          </button>

          {error ? (
            <p role="alert" className="font-body text-sm text-danger">
              <SessionErrorText message={error} />
            </p>
          ) : null}
        </div>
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
  // The bigger discount gets the BEST VALUE flag and the filled button.
  const bestTier = PACKAGE_TIERS.reduce<PackageTier>((bestSoFar, tier) => {
    const bestDiscount = PACKAGE_COPY[bestSoFar].discount;
    return PACKAGE_COPY[tier].discount > bestDiscount ? tier : bestSoFar;
  }, PACKAGE_TIERS[0]!);

  return (
    <section aria-labelledby="packages-heading">
      <div className="rounded-card border border-border bg-surface-raised p-6">
        <h2
          id="packages-heading"
          className="m-0 font-heading text-2xl leading-tight text-heading"
        >
          Packages
        </h2>
        <p className="mt-1 font-body text-sm text-text-secondary">
          Buy credit in bulk at your family&apos;s {groupLabel} rate. Credit never expires.
        </p>

        <div className="mt-5 pt-2 flex flex-col tablet:flex-row tablet:items-stretch gap-6 tablet:gap-4">
          {PACKAGE_TIERS.map((tier) => (
            <PackageCard
              key={tier}
              tier={tier}
              swimmerCount={effectiveGroup}
              bestValue={tier === bestTier}
              successReturnTo={successReturnTo}
            />
          ))}
        </div>

        <p
          className="mt-4 font-body text-[13px] text-text-secondary"
          data-testid="packages-refund-policy"
        >
          Payments and refunds are covered by our{" "}
          <a
            href="/refund-policy"
            className="text-link font-bold underline hover:text-link-hover"
          >
            Payments &amp; Refund Policy
          </a>
          .
        </p>

        <div className="mt-5 pt-4 border-t border-border">
          <ContactBlock prompt="Questions about pricing? Contact Coach Jason." />
        </div>
      </div>
    </section>
  );
}

function PackageCard({
  tier,
  swimmerCount,
  bestValue,
  successReturnTo,
}: {
  tier: PackageTier;
  swimmerCount: SwimmerCount;
  bestValue: boolean;
  successReturnTo: string;
}) {
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const copy = PACKAGE_COPY[tier];
  const { priceCents, creditCents } = packagePrice(tier, swimmerCount);
  const savings = creditCents - priceCents;
  const groupLabel = swimmerCount === 1 ? "PRIVATE" : `${swimmerCount} KIDS`;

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

  const borderClass = bestValue
    ? "border-2 border-accent"
    : "border border-border";
  const buttonClass = bestValue
    ? "bg-accent text-on-accent"
    : "border-[1.5px] border-heading text-heading";

  return (
    <div
      className={`relative flex-1 min-w-0 rounded-card bg-surface-raised ${borderClass} p-5 pt-6 flex flex-col`}
      data-testid={`package-card-${tier}`}
      data-best-value={bestValue ? "true" : undefined}
    >
      {bestValue ? (
        <span
          data-testid="package-best-value-flag"
          className="absolute -top-3 left-5 px-2.5 py-1 rounded-full bg-accent text-on-accent font-body text-[11px] font-extrabold tracking-[0.06em] leading-none"
        >
          BEST VALUE
        </span>
      ) : null}

      <div className="flex items-center justify-between gap-2">
        <h3 className="m-0 font-heading text-2xl leading-tight text-heading">
          {copy.name}
        </h3>
        <span className="px-2.5 py-1 rounded-full bg-pill-countdown-background text-pill-countdown-text font-body text-xs font-extrabold leading-none">
          {copy.discount}% off
        </span>
      </div>

      <p className="mt-1 font-body text-[13px] font-bold tracking-[0.04em] uppercase text-text-secondary tabular-nums">
        {copy.hours} HOURS &middot; {groupLabel}
      </p>

      <div
        className="mt-3.5 flex items-baseline gap-2 flex-wrap tabular-nums"
      >
        <span
          key={`price-${priceCents}`}
          className={`${styles.valuePulse} font-heading text-[32px] leading-none text-heading`}
        >
          {formatDollars(priceCents)}
        </span>
        <span
          key={`credit-${creditCents}`}
          className={`${styles.valuePulse} font-body text-sm text-text-secondary line-through`}
        >
          {formatDollars(creditCents)}
        </span>
      </div>

      <p className="mt-0.5 font-body text-sm font-bold text-pill-countdown-text tabular-nums">
        You save {formatDollars(savings)}
      </p>

      <button
        type="button"
        onClick={handleBuy}
        disabled={pending}
        data-testid={`package-buy-${tier}`}
        className={`mt-4 w-full min-h-12 rounded-full font-body font-bold text-[15px] tracking-wide disabled:opacity-60 focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-surface-raised ${buttonClass} ${PRESS_BUTTON_CLASS}`}
      >
        {pending ? "Starting checkout\u2026" : `Buy ${copy.name}`}
      </button>

      {error ? (
        <p role="alert" className="mt-2 font-body text-sm text-danger">
          <SessionErrorText message={error} />
        </p>
      ) : null}
    </div>
  );
}

// ── History section (preview) ────────────────────────────────────────────────

function HistorySection({ initial }: { initial: BalanceHistoryResponse | null }) {
  const entries = initial?.entries ?? [];
  const preview = entries.slice(0, HISTORY_PREVIEW_LIMIT);
  const hasMore = entries.length > HISTORY_PREVIEW_LIMIT || (initial?.nextCursor ?? null) !== null;
  const groups = groupByLaDay(preview);
  const headingIdPrefix = useId();

  return (
    <section aria-labelledby="history-heading">
      <h2
        id="history-heading"
        className="m-0 mb-4 font-heading text-2xl leading-tight text-heading"
      >
        Recent activity
      </h2>
      {initial === null ? (
        <p className="font-body text-sm text-text-secondary">
          We couldn&apos;t load your activity. Refresh the page to try again.
        </p>
      ) : preview.length === 0 ? (
        <p className="font-body text-sm text-text-secondary">
          Nothing yet. Add credit above to get started.
        </p>
      ) : (
        <div data-testid="balance-history-list" className="flex flex-col gap-4">
          {groups.map((group) => (
            <DayGroup
              key={group.key}
              headingId={`${headingIdPrefix}-${group.key}`}
              heading={group.heading}
              entries={group.entries}
            />
          ))}
        </div>
      )}
      {hasMore ? (
        <Link
          href="/account/balance/history"
          data-testid="view-all-transactions"
          className={`mt-4 inline-flex items-center justify-center w-full min-h-12 rounded-full border-[1.5px] border-heading text-heading font-body font-bold text-[15px] hover:opacity-80 transition-opacity focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring focus-visible:ring-offset-2 focus-visible:ring-offset-background ${PRESS_BUTTON_CLASS}`}
        >
          View all transactions
        </Link>
      ) : null}
    </section>
  );
}

// ── Helpers ──────────────────────────────────────────────────────────────────

interface SegmentPillOption<T extends number> {
  value: T;
  label: string;
  disabled?: boolean;
}

function SegmentPills<T extends number>({
  label,
  ariaLabel,
  options,
  selected,
  onChange,
}: {
  label: string;
  ariaLabel: string;
  options: SegmentPillOption<T>[];
  selected: T;
  onChange: (value: T) => void;
}) {
  const buttonRefs = useRef<Array<HTMLButtonElement | null>>([]);

  function handleKeyDown(event: KeyboardEvent, currentIndex: number) {
    const nextIndex = nextRadioIndex(
      event.key,
      currentIndex,
      options.map((option) => option.disabled === true),
    );
    if (nextIndex === null) return;
    event.preventDefault();
    buttonRefs.current[nextIndex]?.focus();
    onChange(options[nextIndex]!.value);
  }

  return (
    <div>
      <p className="font-body text-sm font-bold text-heading mb-2">{label}</p>
      <div
        role="radiogroup"
        aria-label={ariaLabel}
        className="flex p-1 rounded-full bg-surface-soft"
      >
        {options.map((option, index) => {
          const isSelected = option.value === selected;
          const disabled = option.disabled === true;
          // bg-heading / text-background flip across themes: dark navy
          // selection on light, near-white selection with dark text on
          // dark — matches the mock's --sel/--seltext inversion. Using
          // bg-section here would collapse into the surrounding card
          // under dark theme (same navy family).
          const stateClass = isSelected
            ? "bg-heading text-background"
            : disabled
              ? "text-text-secondary opacity-40"
              : "text-text-secondary hover:text-text";
          return (
            <button
              key={option.value}
              ref={(element) => {
                buttonRefs.current[index] = element;
              }}
              type="button"
              role="radio"
              tabIndex={isSelected ? 0 : -1}
              onKeyDown={(event) => handleKeyDown(event, index)}
              aria-checked={isSelected}
              aria-disabled={disabled || undefined}
              disabled={disabled}
              onClick={() => onChange(option.value)}
              className={`flex-1 min-h-11 rounded-full font-body font-bold text-sm tablet:text-[15px] focus:outline-none focus-visible:ring-2 focus-visible:ring-focus-ring ${stateClass} ${PRESS_BUTTON_CLASS}`}
            >
              {option.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
