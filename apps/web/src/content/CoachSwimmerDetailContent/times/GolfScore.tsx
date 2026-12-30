"use client";

import { useState } from "react";
import type { GolfScoreCategoryTrend, GolfScoreTrend, Sex } from "@swim-app/shared";

import SegmentedControl from "@/components/SegmentedControl";
import { pronounsFor } from "@/lib/pronouns";
import { CARD, EYEBROW } from "../cardStyles";
import { formatAxisDate, formatDayMonth } from "../helpers";
import SwimmerIcon from "../SwimmerIcon";
import LevelBar from "../LevelBar";
import { formatScoreTick } from "./chartScale";
import { golfSwims } from "./swims";
import ValueChart from "./ValueChart";

interface GolfScoreProps {
  trends: GolfScoreTrend[];
  sex: Sex;
}

type StartMethod = GolfScoreCategoryTrend["category"];

const METHOD_LABEL: Record<StartMethod, string> = {
  push_off_in_water: "Push off",
  deck_dive: "Deck dive",
  block_dive: "Block dive",
};

const HEADER_CELL = "py-2 text-left text-xs font-bold tracking-wide text-text-secondary uppercase";
// The golf score endpoint sends grades only. Same names as RATING_SCALE in
// apps/api/src/db/reference/skillsCatalog.ts.
const LEVEL_NAMES: Record<1 | 2 | 3 | 4 | 5, string> = {
  1: "Emerging",
  2: "Developing",
  3: "Competent",
  4: "Advanced",
  5: "Mastery",
};
const LEVEL_COUNT = Object.keys(LEVEL_NAMES).length;

export default function GolfScore({ trends, sex }: GolfScoreProps) {
  const strokes = trends
    .map((trend) => ({
      slug: trend.skillSlug,
      label: strokeOf(trend.skillSlug),
      methods: trend.byCategory.filter((category) => golfSwims(category).length > 0),
    }))
    .filter((stroke) => stroke.methods.length > 0);
  const [strokeSlug, setStrokeSlug] = useState(strokes[0]?.slug);
  const [method, setMethod] = useState<StartMethod | null>(null);
  const stroke = strokes.find((entry) => entry.slug === strokeSlug) ?? strokes[0];
  const active = stroke?.methods.find((entry) => entry.category === method) ?? stroke?.methods[0];
  if (stroke === undefined || active === undefined) return null;

  const swims = golfSwims(active);
  const first = swims[0]!;
  const latest = swims[swims.length - 1]!;
  const change = latest.score - first.score;
  const bands = active.ageBands;
  const middle = bands?.p50 ?? null;

  return (
    <section aria-labelledby="times-golf-heading" className={CARD}>
      <div className="flex flex-col gap-3 desktop:flex-row desktop:items-start desktop:justify-between">
        <div>
          <h2 id="times-golf-heading" className="text-lg text-heading">
            Golf score
          </h2>
          <p className="mt-1 text-sm text-text-secondary">
            Seconds plus strokes for one length. Lower is better.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <div role="group" aria-label="Stroke" className="flex flex-wrap gap-1.5">
            {strokes.map((entry) => (
              <button
                key={entry.slug}
                type="button"
                aria-pressed={entry.slug === stroke.slug}
                onClick={() => setStrokeSlug(entry.slug)}
                className={`min-h-11 rounded-full border px-4 text-sm font-bold transition-transform duration-150 active:scale-[0.97] ${
                  entry.slug === stroke.slug
                    ? "border-ink bg-ink text-background"
                    : "border-border bg-surface-raised text-heading"
                }`}
              >
                {entry.label}
              </button>
            ))}
          </div>
          <SegmentedControl
            name="golf-score-method"
            legend="How the length started"
            visuallyHiddenLegend
            options={stroke.methods.map((entry) => ({
              value: entry.category,
              label: METHOD_LABEL[entry.category],
            }))}
            value={active.category}
            onChange={setMethod}
          />
        </div>
      </div>

      <div className="mt-5 grid gap-6 desktop:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <div className="flex flex-col items-start gap-2.5">
          <p className={EYEBROW}>Latest · {formatDayMonth(latest.sessionDate)}</p>
          <p className="flex flex-wrap items-baseline gap-x-2">
            <b className="text-4xl text-heading tabular-nums">{latest.score.toFixed(1)}</b>
            <span className="text-sm text-text-secondary">
              {latest.timeSeconds.toFixed(1)} s + {latest.strokes} strokes
            </span>
          </p>
          {latest.grade !== null && (
            <p className="flex items-center gap-2 text-sm font-bold text-heading">
              <LevelBar grade={latest.grade as 1 | 2 | 3 | 4 | 5} levelCount={LEVEL_COUNT} />
              {levelName(latest.grade)} · {latest.grade} of {LEVEL_COUNT}
            </p>
          )}
          {swims.length > 1 && change !== 0 && (
            <p
              className={`inline-flex items-center gap-1 text-sm font-bold ${change < 0 ? "text-success" : "text-danger"}`}
            >
              <SwimmerIcon name={change < 0 ? "arrowDown" : "arrowUp"} size={12} />
              {Math.abs(change).toFixed(1)} since {formatDayMonth(first.sessionDate)}
            </p>
          )}
          {bands !== null && middle !== null ? (
            <>
              <p className="rounded-full bg-accent/10 px-2.5 py-0.5 text-xs font-bold text-accent">
                {latest.score < middle
                  ? "Better than the age group middle"
                  : latest.score > middle
                    ? "Behind the age group middle"
                    : "Right at the age group middle"}
              </p>
              <p className="text-sm text-text-secondary">
                Shaded band: the middle half of {bands.bandCount} swimmers in{" "}
                {pronounsFor({ sex }).possessive} age group, latest scores. {stroke.label},{" "}
                {METHOD_LABEL[active.category].toLowerCase()}.
              </p>
            </>
          ) : (
            <p className="text-sm text-text-secondary">
              The age group band shows once enough other swimmers have a score.
            </p>
          )}
        </div>

        <div className="min-w-0">
          <ValueChart
            description={`${stroke.label} golf scores: ${swims
              .map((swim) => `${formatDayMonth(swim.sessionDate)} ${swim.score.toFixed(1)}`)
              .join(", ")}`}
            formatTick={formatScoreTick}
            points={swims.map((swim, index) => ({
              key: swim.key,
              date: formatAxisDate(swim.sessionDate),
              value: swim.score,
              description: `${formatDayMonth(swim.sessionDate)}: ${swim.score.toFixed(1)}`,
              ...(index === swims.length - 1 && {
                label: swim.score.toFixed(1),
                tone: "latest" as const,
              }),
            }))}
            {...(middle !== null && {
              lines: [
                {
                  value: middle,
                  label: `Age group middle ${middle.toFixed(1)}`,
                  tone: "middle" as const,
                },
              ],
            })}
            {...(bands !== null &&
              bands.p25 !== null &&
              bands.p75 !== null && { band: { from: bands.p25, to: bands.p75 } })}
          />
          <p className="mt-2 text-xs text-text-secondary">Lower scores appear higher</p>
          <table className="mt-3 w-full border-collapse text-sm">
            <caption className="sr-only">Every {stroke.label} golf score, newest first</caption>
            <thead>
              <tr>
                <th scope="col" className={HEADER_CELL}>
                  Date
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Time
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Strokes
                </th>
                <th scope="col" className={HEADER_CELL}>
                  Score
                </th>
                <th scope="col" className={`${HEADER_CELL} hidden tablet:table-cell`}>
                  Level
                </th>
              </tr>
            </thead>
            <tbody className="text-text tabular-nums">
              {[...swims].reverse().map((swim) => (
                <tr key={swim.key} className="border-t border-border">
                  <td className="py-2">{formatDayMonth(swim.sessionDate)}</td>
                  <td>{swim.timeSeconds.toFixed(1)}s</td>
                  <td>{swim.strokes}</td>
                  <td className="font-bold text-heading">{swim.score.toFixed(1)}</td>
                  <td className="hidden tablet:table-cell">
                    {swim.grade === null ? "Not rated" : levelName(swim.grade)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </section>
  );
}

function levelName(grade: number): string {
  return LEVEL_NAMES[grade as keyof typeof LEVEL_NAMES] ?? `Level ${grade}`;
}

// Each stroke's golf score is its own skill, and the slug starts with the stroke.
function strokeOf(skillSlug: string): string {
  const stroke = skillSlug.split("-")[0] ?? "";
  return stroke.charAt(0).toUpperCase() + stroke.slice(1);
}
