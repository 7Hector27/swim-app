-- ADR 043: coach-initiated credit for a legacy out-of-band package.
-- Each row credits hours × $120 (1-kid rate per directive); written
-- together with an householdAuditLog row in the same transaction.
--
-- Postgres requires ALTER TYPE ... ADD VALUE to run outside a
-- transaction block. drizzle-kit runs each statement in a custom
-- migration individually, so no BEGIN/COMMIT wrapper is needed here.

ALTER TYPE "balance_entry_type" ADD VALUE IF NOT EXISTS 'legacy_hours_import';
