// Role boundary guard. Scans source files on each side of the parent /
// coach split for imports that belong to the opposite role. The lists
// live in src/lib/api/roles.ts — add there when a new fetcher lands.
//
// Coverage target:
//   - COACH side: src/app/coach/** and src/content/{Coach,Evaluate,
//     SwimmerProgress}* must not import a PARENT_ONLY_FETCHERS name.
//   - PARENT side: src/app/{dashboard,account,household,lessons}/** and
//     src/content/{Account,BalanceHistory,Book,Dashboard,Household,
//     Lesson,Parent,Reschedule,SwimmerPage}* must not import a
//     COACH_ONLY_FETCHERS name.
//
// Intentionally out of scope — these are shared or unauthenticated
// surfaces that don't belong to either role:
//   - src/app/auth/** — unauth: signup, login, confirm, reset password
//   - src/app/leaderboard/** — public opted-in swimmer pages
//   - src/app/calendar/** — public token-based parent calendar link
//   - src/app/{signup,login,forgot-password,reset-password}/** — unauth
//   - src/app/{faq,pricing,privacy,terms,refund-policy}/** — marketing
//   - src/app/{claim,invite,policy-updated}/** — transitional / landing
//   - src/app/api/** — Next.js route-handler proxies
//   - src/components/** and src/lib/** — shared primitives
//
// If a page under one of those surfaces starts pulling role-specific
// data, add its path (or a src/content/ prefix) to the appropriate
// `roots` array below.
//
// The guard is a text scan, not an AST walk, to keep it fast and side-
// effect-free. It matches `<Name>` inside `import { ... }` blocks,
// including multi-line and renamed-via-`as` forms.

// @vitest-environment node

import { describe, it, expect } from "vitest";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, resolve } from "node:path";

import { COACH_ONLY_FETCHERS, PARENT_ONLY_FETCHERS } from "../lib/api/roles";

const WEB_ROOT = resolve(__dirname, "..");

function walkFiles(startDir: string): string[] {
  const files: string[] = [];
  function visit(dir: string): void {
    let entries: string[];
    try {
      entries = readdirSync(dir);
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = join(dir, entry);
      let info;
      try {
        info = statSync(full);
      } catch {
        continue;
      }
      if (info.isDirectory()) visit(full);
      else if (entry.endsWith(".ts") || entry.endsWith(".tsx")) files.push(full);
    }
  }
  visit(startDir);
  return files;
}

function filesIn(roots: string[]): string[] {
  const seen = new Set<string>();
  for (const root of roots) {
    for (const file of walkFiles(join(WEB_ROOT, root))) seen.add(file);
  }
  return Array.from(seen).sort();
}

function dirsMatching(parent: string, prefixes: string[]): string[] {
  const parentAbs = join(WEB_ROOT, parent);
  let entries: string[];
  try {
    entries = readdirSync(parentAbs);
  } catch {
    return [];
  }
  const out: string[] = [];
  for (const entry of entries) {
    if (prefixes.some((prefix) => entry.startsWith(prefix))) {
      const full = join(parentAbs, entry);
      try {
        if (statSync(full).isDirectory()) out.push(`${parent}/${entry}`);
      } catch {
        // skip
      }
    }
  }
  return out;
}

function importedNames(source: string): Set<string> {
  // Matches both single-line and multi-line `import { ... } from "..."`
  // blocks. Captures the brace contents, then splits on commas. Handles
  // `as` renames by taking the pre-`as` original name — that's the one
  // that identifies the role of the import, not the local alias.
  const names = new Set<string>();
  const importRegex = /import\s*(?:type\s+)?\{([^}]+)\}\s*from\s*["'][^"']+["']/g;
  let match: RegExpExecArray | null;
  while ((match = importRegex.exec(source)) !== null) {
    const body = match[1] ?? "";
    for (const rawPart of body.split(",")) {
      const part = rawPart.trim();
      if (part === "") continue;
      // Drop leading `type` keyword (mixed-mode imports).
      const stripped = part.replace(/^type\s+/, "");
      const originalName = stripped.split(/\s+as\s+/)[0]?.trim() ?? "";
      if (originalName !== "") names.add(originalName);
    }
  }
  return names;
}

interface Violation {
  file: string;
  name: string;
}

function findViolations(files: string[], forbidden: readonly string[]): Violation[] {
  const violations: Violation[] = [];
  const forbiddenSet = new Set(forbidden);
  for (const file of files) {
    const source = readFileSync(file, "utf8");
    const names = importedNames(source);
    for (const name of names) {
      if (forbiddenSet.has(name)) {
        violations.push({ file: file.replace(WEB_ROOT, "").replaceAll("\\", "/"), name });
      }
    }
  }
  return violations;
}

describe("role boundary — coach-side files must not import parent-only fetchers", () => {
  it("has no imports from PARENT_ONLY_FETCHERS", () => {
    const roots = [
      "app/coach",
      ...dirsMatching("content", ["Coach", "Evaluate", "SwimmerProgress"]),
    ];
    const files = filesIn(roots).filter((file) => !file.includes("__tests__"));
    const violations = findViolations(files, PARENT_ONLY_FETCHERS);
    expect(violations).toEqual([]);
  });
});

describe("role boundary — parent-side files must not import coach-only fetchers", () => {
  it("has no imports from COACH_ONLY_FETCHERS", () => {
    const roots = [
      "app/dashboard",
      "app/account",
      "app/household",
      "app/lessons",
      ...dirsMatching("content", [
        "Account",
        "BalanceHistory",
        "Book",
        "Dashboard",
        "Household",
        "Lesson",
        "Parent",
        "Reschedule",
        "SwimmerPage",
      ]),
    ];
    const files = filesIn(roots).filter((file) => !file.includes("__tests__"));
    const violations = findViolations(files, COACH_ONLY_FETCHERS);
    expect(violations).toEqual([]);
  });
});
