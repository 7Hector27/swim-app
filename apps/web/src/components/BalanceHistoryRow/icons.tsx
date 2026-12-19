import type { LedgerDetailIcon, LedgerIconKind } from "@swim-app/shared";

// Inline SVGs sized for the balance-history row. Everything is drawn in
// currentColor so the parent can tint with text-text-secondary,
// text-success, text-accent, etc. The two sizes used here are the 16px
// detail icons that sit inline with the row's secondary text and the
// 20px row-kind icon that sits inside the round badge on the left.

// All four row-kind SVGs share:
//   - viewBox 0 0 20 20, display size 20×20 — same visual footprint
//     inside the round badge regardless of which row type it marks.
//   - Artwork centered on (10, 10) so every icon reads as centered when
//     the 20×20 box is centered in the 36-px circle by inline-flex.
//   - strokeWidth 1.75, round caps and joins — matching the detail-
//     icon weight so the row doesn't have one glyph that reads heavier
//     than the rest.
export function RowKindIcon({ kind, className }: { kind: LedgerIconKind; className?: string }) {
  switch (kind) {
    case "receipt":
      return (
        <svg
          viewBox="0 0 20 20"
          width="20"
          height="20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M4 3h12v14l-2-1.5L12 17l-2-1.5L8 17l-2-1.5L4 17V3z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinejoin="round"
          />
          <path
            d="M7 7h6M7 10h6M7 13h4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case "refund":
      // Counter-clockwise rotate — nearly-complete 300° arc with a
      // chevron-bracket arrowhead at the upper-left, reading as "funds
      // returning". Same pattern as Lucide's RotateCcw, sized to this
      // 20×20 grid with the arc centered on (10, 10).
      return (
        <svg
          viewBox="0 0 20 20"
          width="20"
          height="20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M3 10a7 7 0 1 0 7-7 7.6 7.6 0 0 0-5.25 2.13L3 6.5"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M3 2.5V6.5h4"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "plus":
      return (
        <svg
          viewBox="0 0 20 20"
          width="20"
          height="20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M10 4v12M4 10h12"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
    case "adjust":
      // Pencil — translated +1x/-1y from the first draft so its
      // bounding box (x 4..16, y 4..16) centers on (10, 10) like the
      // other three glyphs.
      return (
        <svg
          viewBox="0 0 20 20"
          width="20"
          height="20"
          fill="none"
          aria-hidden="true"
          className={className}
        >
          <path
            d="M4 13l9-9 3 3-9 9H4v-3z"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M12 5l3 3"
            stroke="currentColor"
            strokeWidth="1.75"
            strokeLinecap="round"
          />
        </svg>
      );
  }
}

export function DetailIcon({ kind, className }: { kind: LedgerDetailIcon; className?: string }) {
  const cls = className ?? "text-text-secondary";
  switch (kind) {
    case "clock":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className={cls}>
          <circle cx="8" cy="8" r="6" stroke="currentColor" strokeWidth="1.5" />
          <path d="M8 5v3.2l2 1.3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "pin":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className={cls}>
          <path
            d="M8 2a4 4 0 0 1 4 4c0 3-4 8-4 8s-4-5-4-8a4 4 0 0 1 4-4z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="8" cy="6" r="1.4" fill="currentColor" />
        </svg>
      );
    case "person":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className={cls}>
          <circle cx="8" cy="5.5" r="2.4" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M3.5 13.5c.6-2.2 2.3-3.5 4.5-3.5s3.9 1.3 4.5 3.5"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case "group":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className={cls}>
          <circle cx="6" cy="6" r="2" stroke="currentColor" strokeWidth="1.5" />
          <circle cx="11" cy="6" r="2" stroke="currentColor" strokeWidth="1.5" />
          <path
            d="M2 13c.5-1.8 2-3 4-3s3.5 1.2 4 3"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
          <path
            d="M9 13c.5-1.8 2-3 4-3 .3 0 .6 0 1 .1"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinecap="round"
          />
        </svg>
      );
    case "package":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className={cls}>
          <path
            d="M2.5 5L8 2.5 13.5 5v6L8 13.5 2.5 11V5z"
            stroke="currentColor"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M2.5 5L8 7.7 13.5 5M8 7.7v5.8" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
        </svg>
      );
    case "card":
      return (
        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" aria-hidden="true" className={cls}>
          <rect x="1.5" y="4" width="13" height="9" rx="1.5" stroke="currentColor" strokeWidth="1.5" />
          <path d="M1.5 7h13" stroke="currentColor" strokeWidth="1.5" />
          <path d="M4 10.5h3" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
  }
}

export function ChevronRight({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 16 16"
      width="16"
      height="16"
      fill="none"
      aria-hidden="true"
      className={className ?? "text-text-secondary"}
    >
      <path d="M6 4l4 4-4 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
