// Standards parser + loader for the time-standards feature.
//
// Two modes:
//
//   --parse --file <path> --set-key <key>
//     For set-key=usa-swimming: read the USA Swimming motivational-standards
//     PDF and emit one CSV per course under data/time-standards/parsed/.
//     Rows are validated: girls and boys row counts per age-group block
//     must match, and cuts for each event must be strictly faster
//     B → BB → A → AA → AAA → AAAA. Relay rows and missing events are
//     skipped silently.
//     For set-key=isl: read the ISL qualifying-times CSV (a clean source,
//     no PDF parsing) and emit the standard loader CSV to
//     data/time-standards/isl-qualifying.csv.
//
//   --load --file <csv>
//     Idempotent upsert into standard_cuts, resolving set_key / level_name /
//     age_group_key to foreign keys. Fails loudly if any key is unknown.
//
// Requires `pdftotext` (poppler) only for the USA PDF path; --load and the
// ISL parse path read text with no external tooling, so prod seeding never
// needs poppler.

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
  dump: boolean;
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
    console.error("Usage: standardsImport --parse|--load --file <path> [--set-key <key>] [--dump]");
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
  const dump = argv.includes("--dump");
  return { mode, file: resolve(file), setKey, dump };
}

// ── Shared types ─────────────────────────────────────────────────────────────

type Course = "scy" | "scm" | "lcm";
type Stroke = "free" | "back" | "breast" | "fly" | "im";
type Sex = "female" | "male";

// B/BB/A/AA/AAA/AAAA — girls are read left-to-right (slow → fast), boys
// right-to-left on the page. The parser normalizes both to slow → fast.
const LEVELS_SLOW_TO_FAST = ["B", "BB", "A", "AA", "AAA", "AAAA"] as const;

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
  // String not LevelName: USA uses B..AAAA, ISL uses "ISL Champs", future sets
  // bring their own. Downstream helpers that need to sort by a known tier
  // (USA only) narrow via LEVELS_SLOW_TO_FAST.indexOf().
  levelName: string;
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

// Times in the PDF are M:SS.HH or SS.HH (hundredths).
const TIME_PATTERN = /^(?:\d{1,2}:\d{2}\.\d{2}|\d{1,2}\.\d{2})$/;

function isTimeToken(token: string): boolean {
  return TIME_PATTERN.test(token);
}

function parseTime(token: string): number {
  const parsed = parseSwimTime(token);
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

// Classification for --dump output.
type LineKind =
  | "EMPTY"
  | "TITLE"
  | "DATE"
  | "LEVEL_HEADER"
  | "PAGE"
  | "AGE_HEADER"
  | "DATA"
  | "RELAY_INLINE"
  | "RELAY_WRAP_START"
  | "RELAY_WRAP_SKIP"
  | "UNCLASSIFIED";

const COURSE_BY_TOKEN: ReadonlyMap<string, Course> = new Map([
  ["SCY", "scy"],
  ["SCM", "scm"],
  ["LCM", "lcm"],
]);

// Parse the raw pdftotext output line by line. Each individual-event data row
// is self-contained on one line: 6 girls times, distance, stroke, course,
// 6 boys times (in reverse: AAAA..B). Relay rows (FR-R, MED-R) wrap: the
// course lands on its own next line and the boys times on the line after,
// so a 6-time line with a relay marker consumes two more lines.
function parsePdfText(raw: string, setKey: string, dump: boolean): ParsedCut[] {
  const lines = raw.split(/\r?\n/).map((line) => line.trim());

  const headerPattern =
    /^(10 & under|\d{1,2}-\d{1,2})\s+Girls\s+Event\s+(?:10 & under|\d{1,2}-\d{1,2})\s+Boys$/;
  const levelHeaderPattern = /^B\s+BB\s+A\s+AA\s+AAA\s+AAAA\s+AAAA\s+AAA\s+AA\s+A\s+BB\s+B$/;
  const pagePattern = /^Page \d+ of \d+$/;
  const datePattern = /^\d{1,2}\/\d{1,2}\/\d{4}/;

  const cuts: ParsedCut[] = [];
  let currentAgeGroupKey: string | null = null;
  let skipNextLines = 0;

  const log = (kind: LineKind, lineNumber: number, line: string, extra?: string): void => {
    if (!dump) return;
    const suffix = extra ? ` ${extra}` : "";
    console.log(`[${String(lineNumber).padStart(4, " ")}] ${kind}${suffix}: ${line}`);
  };

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i]!;
    const lineNumber = i + 1;

    if (skipNextLines > 0) {
      log("RELAY_WRAP_SKIP", lineNumber, line);
      skipNextLines -= 1;
      continue;
    }

    if (line === "") {
      log("EMPTY", lineNumber, line);
      continue;
    }
    if (line.startsWith("USA Swimming")) {
      log("TITLE", lineNumber, line);
      continue;
    }
    if (datePattern.test(line)) {
      log("DATE", lineNumber, line);
      continue;
    }
    if (levelHeaderPattern.test(line)) {
      log("LEVEL_HEADER", lineNumber, line);
      continue;
    }
    if (pagePattern.test(line)) {
      log("PAGE", lineNumber, line);
      continue;
    }

    const headerMatch = headerPattern.exec(line);
    if (headerMatch) {
      const label = headerMatch[1]!;
      const key = AGE_GROUP_KEY_BY_LABEL.get(label);
      if (!key) {
        throw new Error(`Unexpected age label '${label}' on line ${lineNumber}`);
      }
      currentAgeGroupKey = key;
      log("AGE_HEADER", lineNumber, line, `→ ${key}`);
      continue;
    }

    // Strip every `*` (both lone `*` tokens and trailing `*` on time tokens).
    const tokens = line
      .split(/\s+/)
      .map((token) => (token.endsWith("*") ? token.slice(0, -1) : token))
      .filter((token) => token.length > 0 && token !== "*");

    const times: number[] = [];
    const nonTimes: string[] = [];
    const timePositions: number[] = [];
    tokens.forEach((token, index) => {
      if (isTimeToken(token)) {
        times.push(parseTime(token));
        timePositions.push(index);
      } else {
        nonTimes.push(token);
      }
    });

    // Case 1: full data row — 12 times with [distance, stroke, course] between
    // the 6th and 7th time.
    if (times.length === 12) {
      const eventTokens = tokens.slice(timePositions[5]! + 1, timePositions[6]!);
      const isRelay = eventTokens.some((token) => token === "FR-R" || token === "MED-R");
      if (isRelay) {
        log("RELAY_INLINE", lineNumber, line);
        continue;
      }
      if (eventTokens.length !== 3) {
        log("UNCLASSIFIED", lineNumber, line, `(bad event tokens: [${eventTokens.join(",")}])`);
        continue;
      }
      const [distStr, strokeToken, courseToken] = eventTokens as [string, string, string];
      const eventDistance = Number(distStr);
      const eventStroke = STROKE_BY_TOKEN.get(strokeToken);
      const course = COURSE_BY_TOKEN.get(courseToken);
      if (!Number.isFinite(eventDistance) || eventDistance <= 0 || !eventStroke || !course) {
        log(
          "UNCLASSIFIED",
          lineNumber,
          line,
          `(bad event meta: ${distStr}/${strokeToken}/${courseToken})`,
        );
        continue;
      }
      if (!currentAgeGroupKey) {
        throw new Error(`Line ${lineNumber}: data row before any age-group header`);
      }
      const girls = times.slice(0, 6);
      // Boys appear reversed on the page (AAAA..B); flip to slow → fast.
      const boys = times.slice(6, 12).reverse();

      // Sanity: strictly faster from B → AAAA (smaller hundredths = faster).
      for (const side of [girls, boys]) {
        for (let k = 1; k < side.length; k += 1) {
          if (!(side[k]! < side[k - 1]!)) {
            throw new Error(
              `Cut times not strictly faster on line ${lineNumber} ` +
                `(${currentAgeGroupKey} ${eventDistance} ${eventStroke} ${course}): [${side.join(", ")}]`,
            );
          }
        }
      }

      LEVELS_SLOW_TO_FAST.forEach((levelName, levelIndex) => {
        cuts.push({
          setKey,
          levelName,
          ageGroupKey: currentAgeGroupKey!,
          eventDistance,
          eventStroke,
          course,
          sex: "female",
          cutTimeHundredths: girls[levelIndex]!,
        });
        cuts.push({
          setKey,
          levelName,
          ageGroupKey: currentAgeGroupKey!,
          eventDistance,
          eventStroke,
          course,
          sex: "male",
          cutTimeHundredths: boys[levelIndex]!,
        });
      });
      log(
        "DATA",
        lineNumber,
        line,
        `→ ${currentAgeGroupKey} ${eventDistance}${eventStroke} ${course}`,
      );
      continue;
    }

    // Case 2: wrapped relay row — 6 times + an event where the course lands
    // on the next line and the boys times on the line after. Skip all three.
    if (times.length === 6 && nonTimes.some((token) => token === "FR-R" || token === "MED-R")) {
      skipNextLines = 2;
      log("RELAY_WRAP_START", lineNumber, line);
      continue;
    }

    log("UNCLASSIFIED", lineNumber, line, `(times=${times.length})`);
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
    const lvl = LEVELS_SLOW_TO_FAST.findIndex((name) => name === c.levelName);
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
    const lvlA = LEVELS_SLOW_TO_FAST.findIndex((name) => name === rowA.levelName);
    const lvlB = LEVELS_SLOW_TO_FAST.findIndex((name) => name === rowB.levelName);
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

// ── ISL CSV parser ───────────────────────────────────────────────────────────

const ISL_STROKE_BY_NAME: ReadonlyMap<string, Stroke> = new Map([
  ["Butterfly", "fly"],
  ["Backstroke", "back"],
  ["Breaststroke", "breast"],
  ["Freestyle", "free"],
  ["Individual Medley", "im"],
]);

const ISL_SEX_BY_NAME: ReadonlyMap<string, Sex> = new Map([
  ["Girls", "female"],
  ["Boys", "male"],
]);

const ISL_AGE_GROUP_KEYS: ReadonlySet<string> = new Set([
  "5-6",
  "7-8",
  "9-10",
  "11-12",
  "13-14",
  "15-18",
]);

const ISL_LEVEL_NAME = "ISL Champs";
const ISL_COURSE: Course = "scy";

function parseIslCsv(path: string): ParsedCut[] {
  const raw = readFileSync(path, "utf8");
  const lines = raw.split(/\r?\n/).filter((line) => line.length > 0);
  const [headerLine, ...dataLines] = lines;
  const expected =
    "event_number,gender,age_group,distance_yd,stroke,course,qualifying_time";
  if (headerLine !== expected) {
    throw new Error(
      `Unexpected ISL source header.\n  Got:      ${headerLine}\n  Expected: ${expected}`,
    );
  }

  const cuts: ParsedCut[] = [];
  dataLines.forEach((line, index) => {
    const lineNo = index + 2;
    const cells = line.split(",");
    if (cells.length !== 7) {
      throw new Error(`Line ${lineNo}: expected 7 columns, got ${cells.length}`);
    }
    const [, genderStr, ageGroupStr, distanceStr, strokeStr, courseStr, timeStr] =
      cells as [string, string, string, string, string, string, string];

    const sex = ISL_SEX_BY_NAME.get(genderStr);
    if (!sex) throw new Error(`Line ${lineNo}: bad gender '${genderStr}'`);
    if (!ISL_AGE_GROUP_KEYS.has(ageGroupStr)) {
      throw new Error(`Line ${lineNo}: bad age group '${ageGroupStr}'`);
    }
    const eventDistance = Number(distanceStr);
    if (!Number.isFinite(eventDistance) || eventDistance <= 0) {
      throw new Error(`Line ${lineNo}: bad distance '${distanceStr}'`);
    }
    const stroke = ISL_STROKE_BY_NAME.get(strokeStr);
    if (!stroke) throw new Error(`Line ${lineNo}: bad stroke '${strokeStr}'`);
    if (courseStr !== "SCY") {
      throw new Error(`Line ${lineNo}: unexpected course '${courseStr}'`);
    }
    const hundredths = parseTime(timeStr);

    cuts.push({
      setKey: "isl",
      levelName: ISL_LEVEL_NAME,
      ageGroupKey: ageGroupStr,
      eventDistance,
      eventStroke: stroke,
      course: ISL_COURSE,
      sex,
      cutTimeHundredths: hundredths,
    });
  });
  return cuts;
}

function sortIslCuts(cuts: ParsedCut[]): ParsedCut[] {
  const ageOrder = ["5-6", "7-8", "9-10", "11-12", "13-14", "15-18"];
  return [...cuts].sort((rowA, rowB) => {
    const aa = ageOrder.indexOf(rowA.ageGroupKey);
    const ab = ageOrder.indexOf(rowB.ageGroupKey);
    if (aa !== ab) return aa - ab;
    if (rowA.sex !== rowB.sex) return rowA.sex.localeCompare(rowB.sex);
    const strokeA = STROKE_ORDER.get(rowA.eventStroke) ?? 99;
    const strokeB = STROKE_ORDER.get(rowB.eventStroke) ?? 99;
    if (strokeA !== strokeB) return strokeA - strokeB;
    return rowA.eventDistance - rowB.eventDistance;
  });
}

function runParseIsl(args: Args): void {
  console.log(`Parsing ${basename(args.file)} …`);
  const cuts = sortIslCuts(parseIslCsv(args.file));

  const outPath = resolve(REPO_ROOT, "data/time-standards/isl-qualifying.csv");
  writeCsv(outPath, cuts);

  console.log(`\nTotal cuts: ${cuts.length}`);
  const byAge = new Map<string, number>();
  for (const cut of cuts) {
    byAge.set(cut.ageGroupKey, (byAge.get(cut.ageGroupKey) ?? 0) + 1);
  }
  console.log("By age group:");
  for (const age of ["5-6", "7-8", "9-10", "11-12", "13-14", "15-18"]) {
    const count = byAge.get(age) ?? 0;
    if (count > 0) console.log(`  ${age}: ${count}`);
  }

  // Spot checks pulled from the ISL source.
  const checks: Array<{
    label: string;
    expected: number;
    where: (c: ParsedCut) => boolean;
  }> = [
    {
      label: "5-6 girls 25 FL SCY",
      expected: 3250,
      where: (c) =>
        c.ageGroupKey === "5-6" && c.sex === "female" &&
        c.eventDistance === 25 && c.eventStroke === "fly",
    },
    {
      label: "9-10 boys 100 IM SCY",
      expected: 9800,
      where: (c) =>
        c.ageGroupKey === "9-10" && c.sex === "male" &&
        c.eventDistance === 100 && c.eventStroke === "im",
    },
    {
      label: "13-14 boys 50 FR SCY",
      expected: 3050,
      where: (c) =>
        c.ageGroupKey === "13-14" && c.sex === "male" &&
        c.eventDistance === 50 && c.eventStroke === "free",
    },
    {
      label: "15-18 girls 50 BR SCY",
      expected: 4000,
      where: (c) =>
        c.ageGroupKey === "15-18" && c.sex === "female" &&
        c.eventDistance === 50 && c.eventStroke === "breast",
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
  console.log(`  ${outPath}`);
}

// ── Modes ────────────────────────────────────────────────────────────────────

function runParse(args: Args): void {
  if (!existsSync(args.file)) {
    console.error(`File not found: ${args.file}`);
    process.exit(1);
  }
  const setKey = args.setKey!;

  if (setKey === "isl") {
    runParseIsl(args);
    return;
  }

  console.log(`Parsing ${basename(args.file)} …`);
  const raw = runPdfToText(args.file);
  const cuts = sortCuts(parsePdfText(raw, setKey, args.dump));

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
