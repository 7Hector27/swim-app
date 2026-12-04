---
description: Run all checks in order and report results. Never fixes anything.
argument-hint: "[quick]"
---

Run these checks from the repo root, in this order, one at a time:

1. pnpm typecheck
2. pnpm lint
3. pnpm test
4. pnpm test:integration
5. `NEXT_DIST_DIR=.next-check rm -rf apps/web/.next-check && NEXT_DIST_DIR=.next-check pnpm --filter web build` (on Windows PowerShell: `Remove-Item -Recurse -Force apps/web/.next-check -ErrorAction SilentlyContinue; $env:NEXT_DIST_DIR = ".next-check"; pnpm --filter web build; Remove-Item Env:NEXT_DIST_DIR`)

Step 5 builds into `.next-check` instead of `.next` so a running `pnpm dev` can never collide with the production build. On Windows, dev and the prod build both writing to the same folder produces intermittent "Invariant: no direct app page entry found for /_not-found" and "Cannot find module './vendor-chunks/...'" prerender errors. `next.config.ts` reads `NEXT_DIST_DIR`; the folder is gitignored. The step wipes `apps/web/.next-check` first so a build failure here is a real failure, not stale cache.

If $ARGUMENTS is "quick", skip step 4.

Before step 4, check that the **test** Supabase stack is running (not the manual one). Integration tests only run against the test stack per ADR 035. Quick check: `pnpm db:test:status` should list running services on ports 54421 / 54422, not report every container stopped. If it isn't up, stop and tell me to run `pnpm db:test:up`. Don't start it yourself.

**Always capture step 4 (and only step 4) to a log file** so a failure never needs a rerun to see what broke. Before running step 4:

- `mkdir -p .check-output`
- Run: `pnpm test:integration 2>&1 | tee .check-output/integration.log` (or the PowerShell equivalent on Windows — pipe the command through `Tee-Object -FilePath .check-output/integration.log`).

The `.check-output/` directory is already gitignored, so the log never leaks into commits.

If step 4 fails, read `.check-output/integration.log` directly to extract:

- Every `FAIL` line and the test name it names.
- Every `×` / `✗` failed-test line.
- The first `Error:` / `AssertionError:` block per failed test with the file path + line number.

Report those failing tests in the output — do NOT rerun step 4 to re-collect names.

Stop at the first failure. Don't fix anything, don't edit files, don't commit, don't push.

Report back in this format:

- A table: step, pass/fail/skipped, how long it took.
- For a failure: the first few errors with file:line, and one line on the likely cause. For step 4, list every failing test name (from the log file, not from memory).
- If everything passed, just say "All checks passed" with the table.
