// Render the updated LessonConfirmed email to HTML and plain text so a
// human can eyeball the "Add to calendar" button copy, the signed-token
// URL, and the fallback when no token is present. Writes two files:
//
//   tmp/lesson-confirmed.html
//   tmp/lesson-confirmed.txt
//
// Run with: pnpm --filter api exec tsx scripts/renderLessonConfirmedEmail.ts

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";

// Point SITE_URL at a predictable host for the URL assertion in the render.
process.env["SITE_URL"] ??= "https://app.axiomaquatics.io";
process.env["NODE_ENV"] ??= "test";
process.env["DATABASE_URL"] ??= "postgres://test:test@localhost:5432/test";
process.env["SUPABASE_URL"] ??= "http://127.0.0.1:54321";
process.env["SUPABASE_PUBLISHABLE_KEY"] ??= "placeholder-anon-key";
process.env["EMAIL_TRANSPORT"] ??= "smtp";
process.env["EMAIL_FROM"] ??= "Axiom Aquatics <lessons@send.axiomaquatics.io>";
process.env["EMAIL_SMTP_HOST"] ??= "127.0.0.1";
process.env["EMAIL_SMTP_PORT"] ??= "54325";

async function main() {
  const { renderEmail } = await import("../src/services/emails/render");
  const { createCalendarToken } = await import("../src/lib/calendarToken");
  const { buildIcs } = await import("../src/services/emails/ics");
  const { default: tsTypes } = await import("../src/services/emails/types");
  void tsTypes;

  const startsAtUtc = "2026-11-01T17:30:00.000Z";
  const endsAtUtc = "2026-11-01T18:00:00.000Z";
  const lessonId = "11111111-2222-3333-4444-555555555555";

  const calendarToken = createCalendarToken({
    lessonIds: [lessonId],
    expiresAtMs: Date.now() + 7 * 24 * 60 * 60 * 1000,
  });

  const payload = {
    lessonId,
    startsAtUtc,
    endsAtUtc,
    durationMinutes: 30,
    startsAtLocalDisplay: "Sat, Nov 1, 2026 at 10:30 AM",
    endsAtLocalDisplay: "Sat, Nov 1, 2026 at 11:00 AM",
    swimmerFirstNames: ["Avery", "Jordan"],
    location: {
      id: "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa",
      name: "Northwood Pool",
      address: "4515 Portola Pkwy",
      city: "Irvine",
      state: "CA",
      zip: "92620",
      isHomePool: false,
    },
    deepLink: `${process.env.SITE_URL}/dashboard/lessons/${lessonId}`,
    actorRole: "parent" as const,
    previousStartsAtUtc: null,
    previousStartsAtLocalDisplay: null,
    declineReason: null,
    expiresAtLocalDisplay: null,
    expiryHoursBeforeStart: null,
    coachFirstName: "Jason",
    initiatedBy: "parent" as const,
    refundAmountCents: null,
    newBalanceCents: null,
    movedForClosure: null,
    calendarToken,
  };

  const rendered = await renderEmail("lesson_confirmed", payload);

  // Generate the matching .ics attachment preview too so the reviewer can
  // compare the hosted link against the attachment contents.
  const built = buildIcs({
    method: "REQUEST",
    sequence: 0,
    payload,
  });

  const outDir = join(process.cwd(), "tmp");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, "lesson-confirmed.html"), rendered.html ?? "");
  writeFileSync(join(outDir, "lesson-confirmed.txt"), rendered.text);
  writeFileSync(join(outDir, "lesson-confirmed.ics"), built.body);

  console.log("Subject:", rendered.subject);
  console.log("Calendar URL:", `${process.env.SITE_URL}/calendar/${calendarToken}`);
  console.log("Wrote:", outDir);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
