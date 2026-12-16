import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { adminDb, closeAdminDb } from "./helpers";

// Guardrail: every user-owned table in the public schema must have row-level
// security enabled. Supabase exposes the public schema over PostgREST, so a
// future developer who forgets `.enableRLS()` in schema.ts (or who creates a
// table via raw SQL without `ENABLE ROW LEVEL SECURITY`) would quietly open
// that table to the anon key. This test fails CI loudly so that mistake can
// never reach a review.
//
// Supabase's own internal tables (auth.*, storage.*, realtime.*, vault.*)
// live in other schemas and are out of scope here — filtering to `public`
// keeps the assertion focused on tables that the app owns.

afterAll(async () => {
  await closeAdminDb();
});

describe("RLS guard — every public table has row-level security enabled", () => {
  it("lists zero tables in public with rowsecurity=false", async () => {
    const rows = await adminDb().execute<{ relname: string }>(sql`
      SELECT c.relname
      FROM pg_class c
      JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public'
        AND c.relkind = 'r'
        AND c.relrowsecurity = false
      ORDER BY c.relname
    `);

    const unprotected = rows.map((row) => row.relname);

    // Assert as array so the failure message lists the offending tables.
    expect(unprotected).toEqual([]);
  });
});
