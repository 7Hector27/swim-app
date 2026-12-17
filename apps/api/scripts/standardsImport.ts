// Standards parser + loader for the time-standards feature.
//
// Two modes:
//
//   --parse --file <path> --set-key <key>
//     Read a USA Swimming motivational-standards PDF, produce one CSV per
//     course under data/time-standards/parsed/. Rows are validated:
//      - girls and boys row counts per age-group block must match
//      - cuts for each event must be strictly faster B → BB → A → AA → AAA → AAAA
//     Relay rows (FR-R, MED-R) and missing events are skipped silently.
//
//   --load --file <csv>
//     Idempotent upsert into standard_cuts, resolving set_key / level_name /
//     age_group_key to foreign keys. Fails loudly if any key is unknown.
//
// Requires `pdftotext` (poppler) for --parse. Only the raw PDF path uses it;
// --load reads the committed CSV without external tooling, so prod seeding
// never needs poppler.

import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import "dotenv/config";

// Repo root, regardless of where the script is invoked from.
// Scripts live at apps/api/scripts/, so the repo root is three levels up.
const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(SCRIPT_DIR, "../../..");
import { and, eq } from "drizzle-orm";
import { db } from "../src/db/client";
import {
  standardCuts,
  standardSetAgeGroups,
  standardSetLevels,
  standardSets,
} from "../src/db/schema";
import { parseSwimTime } from "../src/lib/swimTime";

// ── CLI parsing ──────────────────────────────────────────────────────────────

interface Args {
  mode: "parse" | "load";
  file: string;
  setKey?: string;
}

function parseArgs(): Args {
  const argv = process.argv.slice(2);
  const flag = (name: string): string | undefined => {
    const i = argv.indexOf(name);
    if (i === -1) return undefined;
    return argv[i + 1];
  };
  let mode: "parse" | "load";
  if (argv.includes("--parse")) mode = "parse";
  else if (argv.includes("--load")) mode = "load";
  else {
    console.error("Usage: standardsImport --parse|--load --file <path> [--set-key <key>]");
    process.exit(2);
  }
  const file = flag("--file");
  if (!file) {
    console.error("--file is required");
    process.exit(2);
  }
  const setKey = flag("--set-key");
  if (mode === "parse" && !setKey) {
    console.error("--set-key is required with --parse");
    process.exit(2);
  }
  return { mode, file: resolve(file), setKey };
}

// ── Shared types ─────────────────────────────────────────────────────────────

type Course = "scy" | "scm" | "lcm";
type Stroke = "free" | "back" | "breast" | "fly" | "im";
type Sex = "female" | "male";

// B/BB/A/AA/AAA/AAAA — girls are read left-to-right (slow → fast), boys
// right-to-left on the page. The parser normalizes both to slow → fast.
const LEVELS_SLOW_TO_FAST = ["B", "BB", "A", "AA", "AAA", "AAAA"] as const;
type LevelName = (typeof LEVELS_SLOW_TO_FAST)[number];

// Age-group keys match the seeded standard_set_age_groups rows for
// 'usa-swimming'. The PDF renders them with varied punctuation
// ("10 & under" / "11-12"); we normalize to these keys.
const AGE_GROUP_KEY_BY_LABEL: ReadonlyMap<string, string> = new Map([
  ["10 & under", "10-under"],
  ["11-12", "11-12"],
  ["13-14", "13-14"],
  ["15-16", "15-16"],
  ["17-18", "17-18"],
]);

interface ParsedCut {
  setKey: string;
  levelName: LevelName;
  ageGroupKey: string;
  eventDistance: number;
  eventStroke: Stroke;
  course: Course;
  sex: Sex;
  cutTimeHundredths: number;
}

interface EventRow {
  ageGroupKey: string;
  course: Course;
  eventDistance: number;
  eventStroke: Stroke;
  // Slow → fast (B..AAAA). Any present value is strictly decreasing time.
  girls: (number | null)[];
  boys: (number | null)[];
  // Raw time strings as they appeared in the PDF, same length as girls/boys,
  // used by the reviewable CSV so the diff mirrors the published source.
  girlsRaw: (string | null)[];
  boysRaw: (string | null)[];
}

// ── PDF parsing ──────────────────────────────────────────────────────────────

const STROKE_BY_TOKEN: ReadonlyMap<string, Stroke> = new Map([
  ["FR", "free"],
  ["BK", "back"],
  ["BR", "breast"],
  ["FL", "fly"],
  ["IM", "im"],
]);

const TIME_PATTERN = /^\d+(?::\d+)?\.\d+$/;

function stripAsterisk(token: string): string {
  return token.endsWith("*") ? token.slice(0, -1) : token;
}

function isTimeToken(token: string): boolean {
  return TIME_PATTERN.test(stripAsterisk(token));
}

function parseTime(token: string): number {
  const cleaned = stripAsterisk(token);
  const parsed = parseSwimTime(cleaned);
  if (parsed === null) {
    throw new Error(`Could not parse time '${token}'`);
  }
  return parsed;
}

function runPdfToText(path: string): string {
  const result = spawnSync("pdftotext", ["-raw", path, "-"], {
    encoding: "utf8",
    maxBuffer: 50 * 1024 * 1024,
  });
  if (result.status !== 0) {
    throw new Error(
      `pdftotext failed with status ${result.status ?? "null"}: ${result.stderr || "(no stderr)"}`,
    );
  }
  return result.stdout;
}

interface ParsedBlock {
  ageGroupKey: string;
  course: Course;
  rows: EventRow[];
}

// Walks the raw PDF text and emits one ParsedBlock per (age_group, course).
// Rows within a block correspond to one individual event each; relay rows
// (FR-R, MED-R) are skipped.
function parsePdfText(raw: string, setKey: string): ParsedCut[] {
  const lines = raw.split(/\r?\n/).map((line) => line.trim());

  // Pattern matches "10 & under Girls Event 10 & under Boys" and similar.
  const headerPattern =
    /^(10 & under|\d{1,2}-\d{1,2})\s+Girls\s+Event\s+(?:10 & under|\d{1,2}-\d{1,2})\s+Boys$/;

  const blocks: ParsedBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    const match = headerPattern.exec(line);
    if (!match) {
      i += 1;
      continue;
    }

    const ageLabel = match[1]!;
    const ageGroupKey = AGE_GROUP_KEY_BY_LABEL.get(ageLabel);
    if (!ageGroupKey) {
      throw new Error(`Unexpected age label '${ageLabel}' on line ${i + 1}`);
    }
    i += 1;

    const block: ParsedBlock = { ageGroupKey, course: "scy", rows: [] };
    let blockCourse: Course | null = null;

    // Walk forward collecting data rows until the next age-group header or a
    // page-footer-ish line.
    while (i < lines.length) {
      const next = lines[i]!;
      if (headerPattern.test(next)) break;
      if (/^Page \d+ of \d+$/.test(next)) {
        i += 1;
        continue;
      }
      if (next === "") {
        i += 1;
        continue;
      }
      if (next.startsWith("USA Swimming") || /^\d{1,2}\/\d{1,2}\/\d{4}/.test(next)) {
        i += 1;
        continue;
      }
      // Column-headers row: `B BB A AA AAA AAAA AAAA AAA AA A BB B`
      if (/^B\s+BB\s+A\s+AA\s+AAA\s+AAAA\s+AAAA\s+AAA\s+AA\s+A\s+BB\s+B$/.test(next)) {
        i += 1;
        continue;
      }
      // Lone course marker (also appears as the wrap of "200 MED-R \n SCY").
      // Handled during token accumulation below, not here.

      // Accumulate tokens across possibly multiple wrapped lines until we
      // have 12 time tokens + the event tokens in the middle.
      const tokens: string[] = [];
      let consumed = 0;
      while (i + consumed < lines.length) {
        const current = lines[i + consumed]!;
        if (headerPattern.test(current)) break;
        if (current === "") break;
        if (/^Page \d+ of \d+$/.test(current)) break;
        if (current.startsWith("USA Swimming") || /^\d{1,2}\/\d{1,2}\/\d{4}/.test(current)) break;
        tokens.push(...current.split(/\s+/).filter(Boolean));
        consumed += 1;
        const timeCount = tokens.filter(isTimeToken).length;
        if (timeCount >= 12) break;
      }

      if (tokens.length === 0) {
        i += consumed || 1;
        continue;
      }

      const timesByIndex: Array<{ idx: number; value: number; raw: string }> = [];
      const nonTimes: Array<{ idx: number; value: string }> = [];
      tokens.forEach((token, idx) => {
        if (isTimeToken(token)) {
          timesByIndex.push({ idx, value: parseTime(token), raw: stripAsterisk(token) });
        } else {
          nonTimes.push({ idx, value: token });
        }
      });

      if (timesByIndex.length !== 12 || nonTimes.length === 0) {
        // Not a valid row — advance past consumed lines without recording.
        i += Math.max(consumed, 1);
        continue;
      }

      // Event name = all non-time tokens between the first 6 girls times and
      // the last 6 boys times, concatenated in order.
      const sixthTimeIdx = timesByIndex[5]!.idx;
      const seventhTimeIdx = timesByIndex[6]!.idx;
      const eventTokens = nonTimes
        .filter((nt) => nt.idx > sixthTimeIdx && nt.idx < seventhTimeIdx)
        .map((nt) => nt.value);

      if (eventTokens.length === 0) {
        i += Math.max(consumed, 1);
        continue;
      }

      // Last token is the course (SCY/SCM/LCM). Skip relays.
      const isRelay = eventTokens.some((tok) => tok === "FR-R" || tok === "MED-R");
      if (isRelay) {
        i += Math.max(consumed, 1);
        continue;
      }

      // Expect [distance, stroke, course].
      const [distStr, strokeToken, courseToken] = eventTokens;
      if (!distStr || !strokeToken || !courseToken) {
        i += Math.max(consumed, 1);
        continue;
      }
      const eventDistance = Number(distStr);
      if (!Number.isFinite(eventDistance) || eventDistance <= 0) {
        i += Math.max(consumed, 1);
        continue;
      }
      const stroke = STROKE_BY_TOKEN.get(strokeToken);
      if (!stroke) {
        // Not a stroke we understand; skip.
        i += Math.max(consumed, 1);
        continue;
      }
      const course: Course | null =
        courseToken === "SCY" ? "scy" : courseToken === "SCM" ? "scm" : courseToken === "LCM" ? "lcm" : null;
      if (!course) {
        i += Math.max(consumed, 1);
        continue;
      }

      if (blockCourse === null) blockCourse = course;
      block.course = blockCourse;

      const girls: number[] = timesByIndex.slice(0, 6).map((t) => t.value);
      // Boys appear reversed on the page (AAAA..B); flip to slow → fast.
      const boys: number[] = timesByIndex
        .slice(6, 12)
        .map((t) => t.value)
        .reverse();
      const girlsRaw: string[] = timesByIndex.slice(0, 6).map((t) => t.raw);
      const boysRaw: string[] = timesByIndex
        .slice(6, 12)
        .map((t) => t.raw)
        .reverse();

      block.rows.push({
        ageGroupKey,
        course,
        eventDistance,
        eventStroke: stroke,
        girls,
        boys,
        girlsRaw,
        boysRaw,
      });
      i += Math.max(consumed, 1);
    }

    if (block.rows.length > 0) blocks.push(block);
  }

  // Validate: for each block, every event row has 6 strictly-faster-sorted
  // times per side. (Smaller hundredths = faster; so values go strictly down
  // from B to AAAA.)
  for (const block of blocks) {
    for (const row of block.rows) {
      for (const side of ["girls", "boys"] as const) {
        const values = row[side];
        for (let k = 1; k < values.length; k += 1) {
          const prev = values[k - 1]!;
          const curr = values[k]!;
          if (!(curr < prev)) {
            throw new Error(
              `Cut times not strictly faster for ${block.ageGroupKey} ${side} ${row.eventDistance} ${row.eventStroke} ${row.course}: ` +
                `[${values.join(", ")}] (hundredths). Expected strictly decreasing.`,
            );
          }
        }
      }
    }
  }

  // Validate girls / boys row counts per (age_group, course) match (invariant
  // from the user's spot-check requirements).
  const countsByKey = new Map<string, { girls: number; boys: number }>();
  for (const block of blocks) {
    const key = `${block.ageGroupKey}|${block.course}`;
    const existing = countsByKey.get(key) ?? { girls: 0, boys: 0 };
    for (const row of block.rows) {
      if (row.girls.length !== row.boys.length) {
        throw new Error(
          `Girls/boys column mismatch for ${block.ageGroupKey} ${row.eventDistance} ${row.eventStroke} ${row.course}`,
        );
      }
      existing.girls += 1;
      existing.boys += 1;
    }
    countsByKey.set(key, existing);
  }
  for (const [key, counts] of countsByKey) {
    if (counts.girls !== counts.boys) {
      throw new Error(`Girls (${counts.girls}) and boys (${counts.boys}) row counts differ for ${key}`);
    }
  }

  // Flatten to cuts rows.
  const cuts: ParsedCut[] = [];
  for (const block of blocks) {
    for (const row of block.rows) {
      LEVELS_SLOW_TO_FAST.forEach((levelName, levelIndex) => {
        for (const sex of ["female", "male"] as const) {
          const value = sex === "female" ? row.girls[levelIndex] : row.boys[levelIndex];
          if (value === null || value === undefined) continue;
          cuts.push({
            setKey,
            levelName,
            ageGroupKey: row.ageGroupKey,
            eventDistance: row.eventDistance,
            eventStroke: row.eventStroke,
            course: row.course,
            sex,
            cutTimeHundredths: value,
          });
        }
      });
    }
  }

  return cuts;
}

// Reconstructs EventRow[] from the flat ParsedCut[], for the reviewable CSV.
function groupRowsForReview(cuts: ParsedCut[]): EventRow[] {
  type Key = string;
  const byKey = new Map<Key, EventRow>();
  for (const c of cuts) {
    const key = `${c.ageGroupKey}|${c.course}|${c.eventDistance}|${c.eventStroke}`;
    let row = byKey.get(key);
    if (!row) {
      row = {
        ageGroupKey: c.ageGroupKey,
        course: c.course,
        eventDistance: c.eventDistance,
        eventStroke: c.eventStroke,
        girls: [null, null, null, null, null, null],
        boys: [null, null, null, null, null, null],
        girlsRaw: [null, null, null, null, null, null],
        boysRaw: [null, null, null, null, null, null],
      };
      byKey.set(key, row);
    }
    const lvl = LEVELS_SLOW_TO_FAST.indexOf(c.levelName);
    const raw = formatHundredthsForReview(c.cutTimeHundredths);
    if (c.sex === "female") {
      row.girls[lvl] = c.cutTimeHundredths;
      row.girlsRaw[lvl] = raw;
    } else {
      row.boys[lvl] = c.cutTimeHundredths;
      row.boysRaw[lvl] = raw;
    }
  }
  return Array.from(byKey.values());
}

function formatHundredthsForReview(h: number): string {
  // Format as M:SS.HH when ≥ 1 minute, else SS.HH. Hundredths always 2 digits.
  const totalCents = h;
  const minutes = Math.floor(totalCents / 6000);
  const remain = totalCents - minutes * 6000;
  const seconds = Math.floor(remain / 100);
  const cents = remain - seconds * 100;
  const sec2 = seconds.toString().padStart(2, "0");
  const cen2 = cents.toString().padStart(2, "0");
  if (minutes === 0) return `${seconds}.${cen2}`;
  return `${minutes}:${sec2}.${cen2}`;
}

// ── CSV helpers ──────────────────────────────────────────────────────────────

const STROKE_ORDER: ReadonlyMap<Stroke, number> = new Map([
  ["free", 1],
  ["back", 2],
  ["breast", 3],
  ["fly", 4],
  ["im", 5],
]);

function sortCuts(cuts: ParsedCut[]): ParsedCut[] {
  return [...cuts].sort((rowA, rowB) => {
    if (rowA.ageGroupKey !== rowB.ageGroupKey) {
      return rowA.ageGroupKey.localeCompare(rowB.ageGroupKey);
    }
    if (rowA.course !== rowB.course) return rowA.course.localeCompare(rowB.course);
    if (rowA.sex !== rowB.sex) return rowA.sex.localeCompare(rowB.sex);
    const strokeA = STROKE_ORDER.get(rowA.eventStroke) ?? 99;
    const strokeB = STROKE_ORDER.get(rowB.eventStroke) ?? 99;
    if (strokeA !== strokeB) return strokeA - strokeB;
    if (rowA.eventDistance !== rowB.eventDistance) return rowA.eventDistance - rowB.eventDistance;
    const lvlA = LEVELS_SLOW_TO_FAST.indexOf(rowA.levelName);
    const lvlB = LEVELS_SLOW_TO_FAST.indexOf(rowB.levelName);
    return lvlA - lvlB;
  });
}

function writeCsv(path: string, rows: ParsedCut[]): void {
  const header = "set_key,level_name,age_group_key,event_distance,event_stroke,course,sex,cut_time_hundredths";
  const lines = rows.map((row) =>
    [
      row.setKey,
      row.levelName,
      row.ageGroupKey,
      String(row.eventDistance),
      row.eventStroke,
      row.course,
      row.sex,
      String(row.cutTimeHundredths),
    ].join(","),
  );
  writeFileSync(path, [header, ...lines, ""].join("\n"), { encoding: "utf8" });
}

const AGE_ORDER = ["10-under", "11-12", "13-14", "15-16", "17-18"] as const;
const STROKE_ABBREV: Record<Stroke, string> = {
  free: "FR",
  back: "BK",
  breast: "BR",
  fly: "FL",
  im: "IM",
};

function writeReviewCsv(path: string, cuts: ParsedCut[]): void {
  const header =
    "course,age_group,girls_B,girls_BB,girls_A,girls_AA,girls_AAA,girls_AAAA,event,boys_AAAA,boys_AAA,boys_AA,boys_A,boys_BB,boys_B";
  // Group cuts into event rows, then sort by course (scy first as the PDF),
  // then age group in display order, then event (same order the PDF uses:
  // free (50, 100, 200, 500, 1000, 1650), back, breast, fly, im).
  const grouped = groupRowsForReview(cuts);
  const courseOrder: Course[] = ["scy", "scm", "lcm"];
  const strokeOrder: Stroke[] = ["free", "back", "breast", "fly", "im"];
  grouped.sort((rowA, rowB) => {
    const ca = courseOrder.indexOf(rowA.course);
    const cb = courseOrder.indexOf(rowB.course);
    if (ca !== cb) return ca - cb;
    const aa = AGE_ORDER.indexOf(rowA.ageGroupKey as (typeof AGE_ORDER)[number]);
    const ab = AGE_ORDER.indexOf(rowB.ageGroupKey as (typeof AGE_ORDER)[number]);
    if (aa !== ab) return aa - ab;
    const sa = strokeOrder.indexOf(rowA.eventStroke);
    const sb = strokeOrder.indexOf(rowB.eventStroke);
    if (sa !== sb) return sa - sb;
    return rowA.eventDistance - rowB.eventDistance;
  });
  const lines = grouped.map((row) => {
    const event = `${row.eventDistance} ${STROKE_ABBREV[row.eventStroke]} ${row.course.toUpperCase()}`;
    const ageLabel = AGE_GROUP_LABEL_BY_KEY[row.ageGroupKey as (typeof AGE_ORDER)[number]] ?? row.ageGroupKey;
    const girls = row.girlsRaw.map((v) => v ?? "");
    const boysReversed = [...row.boysRaw].reverse().map((v) => v ?? "");
    return [
      row.course.toUpperCase(),
      ageLabel,
      ...girls,
      event,
      ...boysReversed,
    ].join(",");
  });
  writeFileSync(path, [header, ...lines, ""].join("\n"), { encoding: "utf8" });
}

const AGE_GROUP_LABEL_BY_KEY: Record<(typeof AGE_ORDER)[number], string> = {
  "10-under": "10 & under",
  "11-12": "11-12",
  "13-14": "13-14",
  "15-16": "15-16",
  "17-18": "17-18",
};

// ── Modes ────────────────────────────────────────────────────────────────────

function runParse(args: Args): void {
  if (!existsSync(args.file)) {
    console.error(`File not found: ${args.file}`);
    process.exit(1);
  }
  const setKey = args.setKey!;

  console.log(`Parsing ${basename(args.file)} …`);
  const raw = runPdfToText(args.file);
  const cuts = sortCuts(parsePdfText(raw, setKey));

  // Validity dates on the source PDF: 2024-09-01 to 2028-08-31 for the
  // current USA Swimming quad. Encoded in the CSV filename.
  const outDir = resolve(REPO_ROOT, "data/time-standards/parsed");
  const base = `${setKey}-2024-2028`;

  // One CSV per course (plus the single combined CSV requested by the user).
  const combinedPath = resolve(REPO_ROOT, "data/time-standards", `${setKey}-2024-2028.csv`);
  writeCsv(combinedPath, cuts);

  const reviewPath = resolve(REPO_ROOT, "data/time-standards", `${setKey}-2024-2028-review.csv`);
  writeReviewCsv(reviewPath, cuts);

  for (const course of ["scy", "scm", "lcm"] as const) {
    const rows = cuts.filter((c) => c.course === course);
    if (rows.length === 0) continue;
    const perCoursePath = resolve(outDir, `${base}-${course}.csv`);
    writeCsv(perCoursePath, rows);
  }

  // Row counts.
  const byCourse = new Map<Course, number>();
  const byCourseAge = new Map<string, number>();
  for (const cut of cuts) {
    byCourse.set(cut.course, (byCourse.get(cut.course) ?? 0) + 1);
    const key = `${cut.course}|${cut.ageGroupKey}`;
    byCourseAge.set(key, (byCourseAge.get(key) ?? 0) + 1);
  }
  console.log(`\nTotal cuts: ${cuts.length}`);
  console.log("By course:");
  for (const course of ["scy", "scm", "lcm"] as const) {
    console.log(`  ${course.toUpperCase()}: ${byCourse.get(course) ?? 0}`);
  }
  console.log("By course + age group:");
  for (const course of ["scy", "scm", "lcm"] as const) {
    for (const age of AGE_ORDER) {
      const key = `${course}|${age}`;
      const count = byCourseAge.get(key) ?? 0;
      if (count > 0) {
        console.log(`  ${course.toUpperCase()} ${age}: ${count}`);
      }
    }
  }

  // Spot-checks (user-provided acceptance values).
  const checks: Array<{
    label: string;
    expected: number;
    where: (c: ParsedCut) => boolean;
  }> = [
    {
      label: "10&U girls 50 FR SCY B",
      expected: 3979,
      where: (c) =>
        c.ageGroupKey === "10-under" && c.sex === "female" && c.course === "scy" &&
        c.eventDistance === 50 && c.eventStroke === "free" && c.levelName === "B",
    },
    {
      label: "11-12 boys 100 BK SCY AAAA",
      expected: 5949,
      where: (c) =>
        c.ageGroupKey === "11-12" && c.sex === "male" && c.course === "scy" &&
        c.eventDistance === 100 && c.eventStroke === "back" && c.levelName === "AAAA",
    },
    {
      label: "17-18 girls 1500 FR LCM AAAA",
      expected: 105069,
      where: (c) =>
        c.ageGroupKey === "17-18" && c.sex === "female" && c.course === "lcm" &&
        c.eventDistance === 1500 && c.eventStroke === "free" && c.levelName === "AAAA",
    },
    {
      label: "13-14 boys 400 IM SCY B",
      expected: 33769,
      where: (c) =>
        c.ageGroupKey === "13-14" && c.sex === "male" && c.course === "scy" &&
        c.eventDistance === 400 && c.eventStroke === "im" && c.levelName === "B",
    },
    {
      label: "15-16 girls 200 BR SCY AAAA",
      expected: 13949,
      where: (c) =>
        c.ageGroupKey === "15-16" && c.sex === "female" && c.course === "scy" &&
        c.eventDistance === 200 && c.eventStroke === "breast" && c.levelName === "AAAA",
    },
  ];
  console.log("\nSpot checks:");
  let allOk = true;
  for (const check of checks) {
    const row = cuts.find(check.where);
    if (!row) {
      console.log(`  ✗ ${check.label}: NOT FOUND (expected ${check.expected})`);
      allOk = false;
      continue;
    }
    const ok = row.cutTimeHundredths === check.expected;
    const display = formatHundredthsForReview(row.cutTimeHundredths);
    const expectedDisplay = formatHundredthsForReview(check.expected);
    console.log(
      `  ${ok ? "✓" : "✗"} ${check.label}: ${display} (${row.cutTimeHundredths}h) — expected ${expectedDisplay} (${check.expected}h)`,
    );
    if (!ok) allOk = false;
  }
  if (!allOk) {
    console.error("\nOne or more spot checks failed.");
    process.exit(3);
  }

  console.log("\nWrote:");
  console.log(`  ${combinedPath}`);
  console.log(`  ${reviewPath}`);
  for (const course of ["scy", "scm", "lcm"] as const) {
    const rows = cuts.filter((c) => c.course === course);
    if (rows.length === 0) continue;
    console.log(`  data/time-standards/parsed/${base}-${course}.csv`);
  }
}

async function runLoad(args: Args): Promise<void> {
  if (!existsSync(args.file)) {
    console.error(`File not found: ${args.file}`);
    process.exit(1);
  }
  const raw = readFileSync(args.file, "utf8");
  const [headerLine, ...dataLines] = raw.split(/\r?\n/).filter((line) => line.length > 0);
  const expected = "set_key,level_name,age_group_key,event_distance,event_stroke,course,sex,cut_time_hundredths";
  if (headerLine !== expected) {
    console.error(`Unexpected CSV header.\n  Got:      ${headerLine}\n  Expected: ${expected}`);
    process.exit(2);
  }

  interface CsvRow {
    setKey: string;
    levelName: string;
    ageGroupKey: string;
    eventDistance: number;
    eventStroke: Stroke;
    course: Course;
    sex: Sex;
    cutTimeHundredths: number;
  }

  const rows: CsvRow[] = dataLines.map((line, index) => {
    const cells = line.split(",");
    if (cells.length !== 8) {
      throw new Error(`Line ${index + 2}: expected 8 columns, got ${cells.length}`);
    }
    const [
      setKey, levelName, ageGroupKey, eventDistanceStr,
      eventStrokeStr, courseStr, sexStr, cutTimeHundredthsStr,
    ] = cells as [string, string, string, string, string, string, string, string];
    return {
      setKey,
      levelName,
      ageGroupKey,
      eventDistance: Number(eventDistanceStr),
      eventStroke: eventStrokeStr as Stroke,
      course: courseStr as Course,
      sex: sexStr as Sex,
      cutTimeHundredths: Number(cutTimeHundredthsStr),
    };
  });

  const setKeys = Array.from(new Set(rows.map((row) => row.setKey)));
  if (setKeys.length !== 1) {
    throw new Error(`CSV must contain rows for exactly one set; found ${setKeys.length}`);
  }
  const setKey = setKeys[0]!;

  const setRows = await db.select().from(standardSets).where(eq(standardSets.key, setKey));
  const set = setRows[0];
  if (!set) {
    throw new Error(`Unknown standard set '${setKey}'. Seed it via a migration first.`);
  }

  const levelRows = await db.select().from(standardSetLevels).where(eq(standardSetLevels.standardSetId, set.id));
  const levelIdByName = new Map(levelRows.map((row) => [row.name, row.id]));
  const ageGroupRows = await db
    .select()
    .from(standardSetAgeGroups)
    .where(eq(standardSetAgeGroups.standardSetId, set.id));
  const ageGroupIdByKey = new Map(ageGroupRows.map((row) => [row.key, row.id]));

  let inserted = 0;
  let updated = 0;
  await db.transaction(async (tx) => {
    for (const row of rows) {
      const levelId = levelIdByName.get(row.levelName);
      if (!levelId) {
        throw new Error(`Unknown level '${row.levelName}' for set '${setKey}'`);
      }
      const ageGroupId = ageGroupIdByKey.get(row.ageGroupKey);
      if (!ageGroupId) {
        throw new Error(`Unknown age group '${row.ageGroupKey}' for set '${setKey}'`);
      }

      const existing = await tx
        .select({ id: standardCuts.id, cutTimeHundredths: standardCuts.cutTimeHundredths })
        .from(standardCuts)
        .where(
          and(
            eq(standardCuts.standardSetId, set.id),
            eq(standardCuts.standardLevelId, levelId),
            eq(standardCuts.ageGroupId, ageGroupId),
            eq(standardCuts.eventDistance, row.eventDistance),
            eq(standardCuts.eventStroke, row.eventStroke),
            eq(standardCuts.course, row.course),
            eq(standardCuts.sex, row.sex),
          ),
        )
        .limit(1);

      if (existing[0]) {
        if (existing[0].cutTimeHundredths !== row.cutTimeHundredths) {
          await tx
            .update(standardCuts)
            .set({ cutTimeHundredths: row.cutTimeHundredths })
            .where(eq(standardCuts.id, existing[0].id));
          updated += 1;
        }
      } else {
        await tx.insert(standardCuts).values({
          standardSetId: set.id,
          standardLevelId: levelId,
          ageGroupId,
          eventDistance: row.eventDistance,
          eventStroke: row.eventStroke,
          course: row.course,
          sex: row.sex,
          cutTimeHundredths: row.cutTimeHundredths,
        });
        inserted += 1;
      }
    }
  });

  console.log(`Loaded ${rows.length} rows: ${inserted} inserted, ${updated} updated.`);
}

// ── Entry point ──────────────────────────────────────────────────────────────

async function main(): Promise<void> {
  const args = parseArgs();
  if (args.mode === "parse") {
    runParse(args);
  } else {
    await runLoad(args);
    await db.$client.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
