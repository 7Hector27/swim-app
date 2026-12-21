-- ADR 043: coach-initiated credit for a legacy out-of-band package.
-- Each row credits hours × $120 (1-kid rate per directive); written
-- together with an householdAuditLog row in the same transaction.
--
-- Postgres 12+ allows ALTER TYPE ... ADD VALUE inside a transaction,
-- but the newly added value cannot be used in the SAME transaction
-- unless the enum type itself was created in that tx. Drizzle's
-- runtime migrator (drizzle-orm/postgres-js) wraps every pending
-- migration in one outer transaction, so 0113 + 0114 run together on
-- any DB that already has balance_entry_type and the new value is
-- unusable in 0114's CHECK constraints. See ADR 045 for the pattern:
-- CHECK comparisons that reference the new value cast the enum to
-- text (entry_type::text = 'legacy_hours_import') so Postgres never
-- has to resolve the uncommitted enum label during migration.

ALTER TYPE "balance_entry_type" ADD VALUE IF NOT EXISTS 'legacy_hours_import';
