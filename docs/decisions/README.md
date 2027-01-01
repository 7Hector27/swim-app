# Decision records

| # | Title |
|---|-------|
| [001](001-pnpm-monorepo.md) | pnpm workspaces monorepo |
| [002](002-supabase-local-stack.md) | Supabase local stack replaces docker-compose Postgres |
| [003](003-api-enforces-permissions-rls-deny-all.md) | API enforces permissions, RLS set to deny-all |
| [004](004-profiles-table-signup-trigger-role.md) | profiles table, signup trigger, role never from signup metadata |
| [005](005-age-check-no-birthdate-stored.md) | Age check at signup, birth date never stored |
| [006](006-roles-checked-in-db-not-jwt.md) | App roles checked in the database on every request, not in the JWT |
| [007](007-node-version-nvmrc.md) | Node version pinned with .nvmrc (24) |
| [008](008-no-git-hooks-ci-is-the-gate.md) | No git hooks (lefthook removed), CI is the gate |
| [009](009-no-openapi-docs-yet.md) | No OpenAPI docs yet |
| [010](010-claude-code-setup.md) | Claude Code setup |
| [011](011-three-environments.md) | Three environments: local, dev, prod |
| [012](012-design-token-system-and-theming.md) | Design token system and theming |
| [013](013-theme-toggle-light-default.md) | Theme toggle, light default |
| [014](014-supabase-ssr-web-auth.md) | Supabase SSR web auth |
| [015](015-getuser-over-getclaims.md) | getUser over getClaims |
| [016](016-swimmer-birth-date-and-public-consent.md) | Swimmer birth dates stored; public display requires explicit consent |
| [017](017-households-replace-guardians.md) | Replace guardians table with household model |
| [019](019-skill-catalog-slugs-and-sync.md) | Permanent slugs and catalog sync for the skills rubric |
| [021](021-lesson-approval-rules.md) | Lesson approval rules |
| [022](022-evaluation-sessions-append-only-ratings-void.md) | Evaluation sessions: append-only ratings with void |
| [023](023-leaderboard-eligibility-and-scoring-rules.md) | Leaderboard eligibility and scoring rules (draft — confirm with Jason) |
| [024](024-screen-model.md) | Screen model replaces per-session category |
| [025](025-golf-score-age-groups.md) | Golf score age-group bands use standard swim-meet age groups |
| [026](026-availability-seasons-overrides-defaults.md) | Availability uses default hours + seasons + one-off overrides |
| [027](027-google-calendar-sync.md) | Google Calendar sync for coach lessons |
| [028](028-parent-booking-emails.md) | Parent booking emails via transactional outbox |
| [029](029-coach-booking.md) | Coach booking on behalf of a family |
| [030](030-parent-batch-booking.md) | Parent multi-lesson batch booking (manual + weekly repeat) |
| [031](031-coach-alerts-web-push.md) | Coach alerts via web push |
| [032](032-correction-rows-for-editing-evaluations.md) | Correction rows for editing evaluations |
| [033](033-coach-bulk-cancel.md) | Cancellation policy and coach bulk cancel |
| [034](034-parent-account-deletion.md) | Parent account deletion |
| [035](035-test-database-isolation.md) | Dedicated test Supabase stack |
| [036](036-payments-stripe-prepaid-balance.md) | Payments and prepaid household balance via Stripe (draft) |
| [037](037-parent-progress-data-surfaces.md) | Parent progress data surfaces |
| [038](038-coach-created-swimmers.md) | Coach-created (unlinked) swimmers and family claim |
| [039](039-multi-set-time-standards.md) | Multi-set time standards, meets reshape, and DQ flag |
| [040](040-household-home-pools.md) | Household home pools (multi-pool, coach-managed, GCal full address) |
| [041](041-coach-batch-booking.md) | Coach batch booking (Multiple + Weekly) |
| [042](042-pool-priority-and-closures.md) | Pool priority, yearly closures, and auto-move |
| [043](043-pricing-model.md) | Pricing model, per-swimmer rates, legacy-hours import |
| [044](044-real-drive-times-and-parent-home-pools.md) | Real drive times via Google Routes + parent-added home pools |
| [045](045-enum-add-value-in-drizzle-transaction.md) | Enum ADD VALUE + CHECK pattern for drizzle's single-tx migrator |
| [046](046-dark-theme-bluer-navy.md) | Dark theme — bluer navy palette (supersedes dark values in 012) |
| [047](047-coach-swimmer-page-skill-status.md) | Coach swimmer page: skill status rules and evaluation-date order |
| [048](048-leaderboard-rework.md) | Leaderboard rework: Everyone and club boards (updates 023) |
| [049](049-times-and-cuts-tabs.md) | Times and Cuts tabs, read-only cut times (updates 039) |
| [050](050-search-indexing-by-environment.md) | Only production is indexable by search engines |
| [051](051-locking-lessons-before-changing-them.md) | Locking lessons before changing them, and what a family can change |
