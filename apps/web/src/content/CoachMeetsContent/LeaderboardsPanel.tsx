"use client";

import type { LeaderboardSummary } from "@swim-app/shared";

import { BOARD_CARDS } from "@/content/LeaderboardLandingContent/boardCards";

interface LeaderboardsPanelProps {
  summary: LeaderboardSummary | null;
}

export default function LeaderboardsPanel({ summary }: LeaderboardsPanelProps) {
  if (summary === null) {
    return (
      <p className="text-sm text-text-secondary">
        Couldn&apos;t load this. Refresh to try again.
      </p>
    );
  }

  const cards = summary.qualifying.map((board) => BOARD_CARDS[board]);

  return (
    <div className="flex flex-col gap-4">
      <p className="text-sm text-text-secondary">
        Personal bests across every swimmer whose family opted in. Parents see
        these boards too.
      </p>
      {cards.length === 0 ? (
        <p className="text-sm text-text-secondary">
          Not enough results yet. Check back after the next meet.
        </p>
      ) : (
        <div className="grid grid-cols-1 gap-4 tablet:grid-cols-3">
          {cards.map((card) => (
            <a
              key={card.href}
              href={card.href}
              className="rounded-card border border-border p-5 flex flex-col gap-2 hover:border-accent transition-colors duration-150"
            >
              <p className="text-text font-bold text-sm">{card.title}</p>
              <p className="text-text-secondary text-xs">{card.description}</p>
              <span className="text-accent text-xs font-semibold mt-auto">
                View board &rsaquo;
              </span>
            </a>
          ))}
        </div>
      )}
    </div>
  );
}
