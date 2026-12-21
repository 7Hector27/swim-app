# ADR 045: ALTER TYPE ADD VALUE + CHECK pattern for drizzle's single-tx migrator

**Status:** accepted
**Date:** 2026-12-21
**Context trigger:** Dev-migrations CI failed on migration 0114 with `PostgresError 55P04: unsafe use of new value "legacy_hours_import" of enum type balance_entry_type`. The run rolled back; dev is unchanged. Prod would have hit the same failure on the next deploy.

## Context

Migration 0113 (ADR 043) extends `balance_entry_type`:

```sql
ALTER TYPE "balance_entry_type" ADD VALUE IF NOT EXISTS 'legacy_hours_import';
```

Migration 0114 — the very next file — uses that value in two `household_balance_ledger` CHECK constraints:

```sql
OR ("entry_type" = 'legacy_hours_import' AND "amount_cents" > 0)
```

Local-from-scratch migrates and the integration CI pass. Dev (and prod) fail because they already have `balance_entry_type` from an earlier migration — only 0113+0114+… were pending in the latest migrate run.

### Two load-bearing Postgres facts

1. **PG 12+ accepts `ALTER TYPE … ADD VALUE` inside a transaction** (earlier versions required it to be a standalone statement). Our tooling always ran on PG 15+, so we were never actually forced to run it outside a tx — the comment in 0113 saying so was based on obsolete advice.
2. **The newly added enum value is not resolvable in the same transaction, *except* when the type itself was created in that transaction.** This is the carve-out that makes fresh DBs pass: the enum is `CREATE TYPE`d and `ADD VALUE`d and USED all inside one migrate-from-scratch tx. On a long-lived DB where the type already exists, PG refuses to resolve the uncommitted enum label and raises `55P04`.

### One load-bearing Drizzle fact

`drizzle-orm/postgres-js`'s runtime migrator (`pg-core/dialect.cjs:62`) wraps **all pending migrations** in one outer `session.transaction(...)`:

```js
await session.transaction(async (tx) => {
  for await (const migration of migrations) {
    if (!lastDbMigration || Number(lastDbMigration.created_at) < migration.folderMillis) {
      for (const stmt of migration.sql) await tx.execute(sql.raw(stmt));
      await tx.execute(sql`insert into __drizzle_migrations ...`);
    }
  }
});
```

Observations:
- All pending migration files share one tx. There is no per-file sub-transaction.
- Migrations are tracked by `created_at` (folder millis), not by hash. The hash column is inserted but never read, so **editing a migration file after application is safe** — drizzle will skip already-applied migrations by timestamp alone.

## Decision

When a migration adds an enum value and a **later pending migration** references that value, the later migration casts the enum column to `text` on the lines that reference the new value:

```sql
OR ("entry_type"::text = 'legacy_hours_import' AND "amount_cents" > 0)
OR ("entry_type"::text NOT IN ('coach_adjustment', 'legacy_hours_import') AND "reason" IS NULL)
```

The cast folds the enum reference into a text literal at CHECK-compile time. Postgres never has to dereference the uncommitted enum label during migration, so `55P04` goes away. The runtime behavior of the CHECK is identical — the column's text representation equals the label.

### Where the cast lives

- **In the migration SQL file** (the source of truth for what runs against the DB).
- **Not in `schema.ts`.** `drizzle-kit` interprets the `::text` cast in a `check()` body as drift and emits a spurious no-op migration on the next `pnpm db:generate`. Keep the literal un-cast in `schema.ts`, with a comment pointing at this ADR, and verify `pnpm db:generate` reports "No schema changes" after any edit.

### Alternatives considered

1. **Run `ALTER TYPE ADD VALUE` outside the transaction in `migrate.ts`.** Would work and would be a "general" fix, but it leaks per-value DB knowledge into the migrator and requires a new entry for every future enum addition. Rejected: the cast is adjacent to the migration that caused the bug and reads naturally.
2. **Rewrite 0113 as a type swap** (rename old enum, create new, migrate columns, drop old). Heavy, risky on columns with existing CHECK constraints, and unnecessary when CHECK semantics are the only user of the new value during migration.

## Convention going forward

When adding an enum value in migration N and referencing it in migration N+1 (or later, up to the next full-stack deploy):

1. Keep `ALTER TYPE … ADD VALUE IF NOT EXISTS …` in its own custom migration.
2. In any migration in the same migrator batch that references the new value, cast the column to `text` for *every line that mentions the new label* — CHECK bodies, backfill `WHERE` clauses, etc.
3. Mirror the un-cast form in `schema.ts` with a comment pointing here. Verify `db:generate` is clean.
4. If the follow-up migration is deployed strictly after the ADD VALUE has committed (separate migrate runs), the cast is unnecessary — but harmless. Keep it unless there's a reason to remove it.

## Consequences

- One-time edit to existing migrations 0113 (comment correction) and 0114 (cast added). Drizzle skips both by timestamp on DBs that already applied them, so no downstream metadata drift.
- Future enum additions follow the pattern documented above.
- `docs/plans/pricing-update.md` and ADR 043 are updated where they claimed `ALTER TYPE ADD VALUE` runs outside a transaction.
