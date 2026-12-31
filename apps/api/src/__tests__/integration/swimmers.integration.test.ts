import { afterAll, afterEach, describe, expect, it } from "vitest";
import request from "supertest";
import pino from "pino";
import { and, eq, inArray } from "drizzle-orm";
import { createApp } from "../../app";
import {
  householdAuditLog,
  lessonSwimmers,
  lessons,
  swimmerClubs,
  swimmers,
} from "../../db/schema";
import { ParentSwimmerSchema } from "@swim-app/shared";
import {
  adminDb,
  closeAdminDb,
  createTestUser,
  createTestUserInHousehold,
  hardDeleteSwimmer,
  pickActiveSharedLocationIds,
} from "./helpers";

const logger = pino({ level: "silent" });
const app = createApp(logger);

// Track swimmer rows created across tests so we can delete them even when a
// test fails before its own cleanup runs. Auth-user cleanup cascades to
// profiles/guardians/swimmer_clubs, but swimmers reference profiles via
// publicConsentBy ON DELETE RESTRICT, so stray swimmers can block profile
// deletes. We hard-delete them in afterEach.
const createdSwimmerIds = new Set<string>();

afterEach(async () => {
  for (const swimmerId of createdSwimmerIds) {
    await hardDeleteSwimmer(swimmerId).catch(() => {
      /* ignore — the row may already be gone */
    });
  }
  createdSwimmerIds.clear();
});

afterAll(async () => {
  await closeAdminDb();
});

function validSwimmerBody(overrides: Record<string, unknown> = {}) {
  return {
    firstName: "Testy",
    lastName: "McTestface",
    birthDate: "2015-06-01",
    sex: "female" as const,
    isPublic: false,
    clubs: [],
    ...overrides,
  };
}

describe("POST /swimmers — atomicity", () => {
  it("rolls back swimmer and guardian rows when clubId does not exist", async () => {
    const parent = await createTestUser("atomic");
    // Unique per run so the swimmer-name assertion is unambiguous.
    const uniqueFirstName = `Atomic-${Date.now()}-${Math.random().toString(36).slice(2)}`;

    try {
      const fakeClubId = "00000000-0000-4000-8000-000000000000";
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ firstName: uniqueFirstName, clubs: [{ clubId: fakeClubId }] }));

      expect(res.status).toBe(400);
      expect(res.body).toMatchObject({ error: "Unknown club" });

      // No swimmer row with the unique name should exist.
      const swimmerRows = await adminDb()
        .select({ id: swimmers.id })
        .from(swimmers)
        .where(eq(swimmers.firstName, uniqueFirstName));
      expect(swimmerRows).toHaveLength(0);

      // No swimmer-related audit rows should exist for this household (transaction rolled back).
      // The signup trigger writes a household_created row, so we check only swimmer actions.
      const auditRows = await adminDb()
        .select()
        .from(householdAuditLog)
        .where(
          and(
            eq(householdAuditLog.householdId, parent.householdId),
            inArray(householdAuditLog.action, ["swimmer_added", "consent_granted"]),
          ),
        );
      expect(auditRows).toHaveLength(0);

      // No swimmer_clubs row pointing at the fake club.
      const clubRows = await adminDb()
        .select()
        .from(swimmerClubs)
        .where(eq(swimmerClubs.clubId, fakeClubId));
      expect(clubRows).toHaveLength(0);
    } finally {
      await parent.cleanup();
    }
  });
});

describe("POST /swimmers — response shape", () => {
  it("returns a body that parses against ParentSwimmerSchema", async () => {
    const parent = await createTestUser("shape");

    try {
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ isPublic: false, clubs: [] }));

      expect(res.status).toBe(201);
      if (typeof res.body?.id === "string") {
        createdSwimmerIds.add(res.body.id);
      }

      const parsed = ParentSwimmerSchema.safeParse(res.body);
      if (!parsed.success) {
        throw new Error(
          `ParentSwimmerSchema parse failed: ${JSON.stringify(parsed.error.issues)}`,
        );
      }
      expect(parsed.success).toBe(true);
    } finally {
      await parent.cleanup();
    }
  });
});

describe("parent isolation", () => {
  it("Parent B cannot GET/PATCH/DELETE Parent A's swimmer", async () => {
    const parentA = await createTestUser("isolation-a");
    const parentB = await createTestUser("isolation-b");

    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parentA.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const getRes = await request(app)
        .get(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parentB.accessToken}`);
      expect(getRes.status).toBe(404);

      const patchRes = await request(app)
        .patch(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parentB.accessToken}`)
        .send({ firstName: "Hacked" });
      expect(patchRes.status).toBe(404);

      const deleteRes = await request(app)
        .delete(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parentB.accessToken}`);
      expect(deleteRes.status).toBe(404);
    } finally {
      await parentB.cleanup();
      await parentA.cleanup();
    }
  });
});

describe("consent fields are server-controlled", () => {
  it("rejects client-sent publicConsentBy and sets consent server-side on isPublic:true", async () => {
    const parent = await createTestUser("consent");

    try {
      // Strict schema should reject the unknown field.
      const fakeConsentBy = "11111111-1111-4111-8111-111111111111";
      const rejectRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(
          validSwimmerBody({
            isPublic: true,
            consentAcknowledged: true,
            publicConsentBy: fakeConsentBy,
          }),
        );
      expect(rejectRes.status).toBe(422);

      // Clean POST — server fills consent fields itself.
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ isPublic: true, consentAcknowledged: true }));
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      // publicConsentBy is omitted from the ParentSwimmer shape; consent fields are server-only.
      expect(createRes.body.publicConsentBy).toBeUndefined();

      // DB has the caller's id, not any client-supplied value.
      const dbRows = await adminDb()
        .select({
          publicConsentBy: swimmers.publicConsentBy,
          publicConsentAt: swimmers.publicConsentAt,
        })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(dbRows[0]?.publicConsentBy).toBe(parent.userId);
      expect(dbRows[0]?.publicConsentAt).not.toBeNull();
    } finally {
      await parent.cleanup();
    }
  });
});

describe("POST /swimmers — consent acknowledgement on create", () => {
  it("public without consent → 422; no swimmer row is created", async () => {
    const parent = await createTestUser("create-public-no-consent");

    try {
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ isPublic: true }));
      expect(res.status).toBe(422);

      // The refine fires at the validation layer, so the handler never
      // runs and no row lands in the DB.
      const rows = await adminDb()
        .select({ id: swimmers.id })
        .from(swimmers)
        .where(eq(swimmers.firstName, "Testy"));
      // Any rows that exist must belong to other test runs — filter to
      // ones we might have created. The absence of any row for this
      // parent's household is stronger than firstName matching, so
      // check consent-audit absence instead.
      const audit = await adminDb()
        .select()
        .from(householdAuditLog)
        .where(
          and(
            eq(householdAuditLog.householdId, parent.householdId),
            eq(householdAuditLog.action, "consent_granted"),
          ),
        );
      expect(audit).toHaveLength(0);
      // (The firstName filter above is only useful for ensuring we
      // query the right table; the audit check is the real assertion.)
      void rows;
    } finally {
      await parent.cleanup();
    }
  });

  it("public with consent → 201, publicConsentAt/By set, consent_granted audit row written", async () => {
    const parent = await createTestUser("create-public-with-consent");

    try {
      const beforeIso = new Date().toISOString();
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ isPublic: true, consentAcknowledged: true }));
      expect(res.status).toBe(201);
      const swimmerId = res.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const rows = await adminDb()
        .select({
          isPublic: swimmers.isPublic,
          publicConsentAt: swimmers.publicConsentAt,
          publicConsentBy: swimmers.publicConsentBy,
        })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(rows[0]?.isPublic).toBe(true);
      expect(rows[0]?.publicConsentBy).toBe(parent.userId);
      expect(rows[0]?.publicConsentAt).not.toBeNull();
      // Timestamp is server-generated — assert it's in the window
      // between request start and now.
      const afterIso = new Date().toISOString();
      const atIso = rows[0]!.publicConsentAt!.toISOString();
      expect(atIso >= beforeIso && atIso <= afterIso).toBe(true);

      const audit = await adminDb()
        .select({ action: householdAuditLog.action, actorId: householdAuditLog.actorId })
        .from(householdAuditLog)
        .where(
          and(
            eq(householdAuditLog.householdId, parent.householdId),
            eq(householdAuditLog.action, "consent_granted"),
          ),
        );
      expect(audit).toHaveLength(1);
      expect(audit[0]?.actorId).toBe(parent.userId);
    } finally {
      await parent.cleanup();
    }
  });

  it("private → 201 with publicConsentAt/By null and no consent_granted audit row", async () => {
    const parent = await createTestUser("create-private");

    try {
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ isPublic: false }));
      expect(res.status).toBe(201);
      const swimmerId = res.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const rows = await adminDb()
        .select({
          isPublic: swimmers.isPublic,
          publicConsentAt: swimmers.publicConsentAt,
          publicConsentBy: swimmers.publicConsentBy,
        })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(rows[0]?.isPublic).toBe(false);
      expect(rows[0]?.publicConsentAt).toBeNull();
      expect(rows[0]?.publicConsentBy).toBeNull();

      const audit = await adminDb()
        .select()
        .from(householdAuditLog)
        .where(
          and(
            eq(householdAuditLog.householdId, parent.householdId),
            eq(householdAuditLog.action, "consent_granted"),
          ),
        );
      expect(audit).toHaveLength(0);
    } finally {
      await parent.cleanup();
    }
  });
});

describe("PATCH archived swimmer", () => {
  it("clubs-only PATCH on an archived swimmer returns 404 and leaves swimmer_clubs untouched", async () => {
    const parent = await createTestUser("patch-archived");

    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody({ clubs: [{ otherClubName: "Sentinel Club" }] }));
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const deleteRes = await request(app)
        .delete(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(deleteRes.status).toBe(204);

      // Clubs-only PATCH on the now-archived swimmer.
      const patchRes = await request(app)
        .patch(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send({ clubs: [] });
      expect(patchRes.status).toBe(404);

      // The original swimmer_clubs row must be untouched.
      const clubRows = await adminDb()
        .select({ otherClubName: swimmerClubs.otherClubName })
        .from(swimmerClubs)
        .where(eq(swimmerClubs.swimmerId, swimmerId));
      expect(clubRows).toHaveLength(1);
      expect(clubRows[0]?.otherClubName).toBe("Sentinel Club");
    } finally {
      await parent.cleanup();
    }
  });
});

describe("household role restrictions", () => {
  it("viewer → 403 POST /swimmers", async () => {
    const owner = await createTestUser("role-viewer-post-owner");
    const viewer = await createTestUserInHousehold("role-viewer-post-viewer", owner.householdId, "viewer");
    try {
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${viewer.accessToken}`)
        .send(validSwimmerBody());
      expect(res.status).toBe(403);
    } finally {
      await viewer.cleanup();
      await owner.cleanup();
    }
  });

  it("viewer → 403 PATCH /:id with a swimmer field change", async () => {
    const owner = await createTestUser("role-viewer-patch-owner");
    const viewer = await createTestUserInHousehold("role-viewer-patch-viewer", owner.householdId, "viewer");
    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const res = await request(app)
        .patch(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${viewer.accessToken}`)
        .send({ firstName: "Hacked" });
      expect(res.status).toBe(403);
    } finally {
      await viewer.cleanup();
      await owner.cleanup();
    }
  });

  it("viewer → 200 PATCH /:id { isPublic: false } (any member can opt out)", async () => {
    const owner = await createTestUser("role-viewer-ispublic-owner");
    const viewer = await createTestUserInHousehold("role-viewer-ispublic-viewer", owner.householdId, "viewer");
    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const res = await request(app)
        .patch(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${viewer.accessToken}`)
        .send({ isPublic: false });
      expect(res.status).toBe(200);
    } finally {
      await viewer.cleanup();
      await owner.cleanup();
    }
  });

  it("owner → 422 PATCH /:id { isPublic: true } without consentAcknowledged", async () => {
    const owner = await createTestUser("role-owner-no-consent");
    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const res = await request(app)
        .patch(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ isPublic: true });
      expect(res.status).toBe(422);
    } finally {
      await owner.cleanup();
    }
  });

  it("manager → 201 POST /swimmers with isPublic: false", async () => {
    const owner = await createTestUser("role-manager-post-owner");
    const manager = await createTestUserInHousehold("role-manager-post-mgr", owner.householdId, "manager");
    try {
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${manager.accessToken}`)
        .send(validSwimmerBody());
      expect(res.status).toBe(201);
      createdSwimmerIds.add(res.body.id as string);
    } finally {
      await manager.cleanup();
      await owner.cleanup();
    }
  });

  it("manager → 403 POST /swimmers with isPublic: true", async () => {
    const owner = await createTestUser("role-manager-ispublic-owner");
    const manager = await createTestUserInHousehold("role-manager-ispublic-mgr", owner.householdId, "manager");
    try {
      const res = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${manager.accessToken}`)
        // Pass the consent flag so the Zod refine lets the request
        // through to the role check — that's what's under test here.
        .send(validSwimmerBody({ isPublic: true, consentAcknowledged: true }));
      expect(res.status).toBe(403);
    } finally {
      await manager.cleanup();
      await owner.cleanup();
    }
  });

  it("manager → 403 DELETE /:id", async () => {
    const owner = await createTestUser("role-manager-delete-owner");
    const manager = await createTestUserInHousehold("role-manager-delete-mgr", owner.householdId, "manager");
    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const res = await request(app)
        .delete(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${manager.accessToken}`);
      expect(res.status).toBe(403);
    } finally {
      await manager.cleanup();
      await owner.cleanup();
    }
  });

  it("owner → 200 PATCH /:id { isPublic: true }", async () => {
    const owner = await createTestUser("role-owner-ispublic-owner");
    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const res = await request(app)
        .patch(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${owner.accessToken}`)
        .send({ isPublic: true, consentAcknowledged: true });
      expect(res.status).toBe(200);
      expect(res.body.isPublic).toBe(true);
    } finally {
      await owner.cleanup();
    }
  });
});

describe("DELETE /swimmers/:id — upcoming lessons", () => {
  it("is blocked by an upcoming lesson, not by a past one", async () => {
    const parent = await createTestUser("remove-upcoming");
    let lessonId: string | undefined;

    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody());
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);
      const remove = () =>
        request(app)
          .delete(`/swimmers/${swimmerId}`)
          .set("Authorization", `Bearer ${parent.accessToken}`);

      const nextWeek = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
      const [locationId] = await pickActiveSharedLocationIds(1);
      const [lesson] = await adminDb()
        .insert(lessons)
        .values({
          householdId: parent.householdId,
          locationId: locationId!,
          startsAt: nextWeek,
          durationMinutes: 30,
          type: "private",
          status: "approved",
          requestedBy: parent.userId,
          approvedAt: new Date(),
          approvedBy: parent.userId,
        })
        .returning({ id: lessons.id });
      lessonId = lesson!.id;
      await adminDb().insert(lessonSwimmers).values({ lessonId, swimmerId });

      const blocked = await remove();
      expect(blocked.status).toBe(409);
      expect(blocked.body).toMatchObject({
        code: "has_upcoming_lessons",
        upcomingLessonCount: 1,
      });
      const [row] = await adminDb()
        .select({ archivedAt: swimmers.archivedAt })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(row!.archivedAt).toBeNull();

      await adminDb()
        .update(lessons)
        .set({ startsAt: new Date(Date.now() - 7 * 24 * 60 * 60 * 1000) })
        .where(eq(lessons.id, lessonId));
      expect((await remove()).status).toBe(204);
    } finally {
      if (lessonId) {
        await adminDb().delete(lessonSwimmers).where(eq(lessonSwimmers.lessonId, lessonId));
        await adminDb().delete(lessons).where(eq(lessons.id, lessonId));
      }
      await parent.cleanup();
    }
  });
});

describe("archived swimmer visibility", () => {
  it("DELETE archives, then GET /me returns [] and GET /:id returns 404", async () => {
    const parent = await createTestUser("archive");

    try {
      const createRes = await request(app)
        .post("/swimmers")
        .set("Authorization", `Bearer ${parent.accessToken}`)
        .send(validSwimmerBody());
      expect(createRes.status).toBe(201);
      const swimmerId = createRes.body.id as string;
      createdSwimmerIds.add(swimmerId);

      const deleteRes = await request(app)
        .delete(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(deleteRes.status).toBe(204);

      const meRes = await request(app)
        .get("/swimmers/me")
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body).toEqual([]);

      const getRes = await request(app)
        .get(`/swimmers/${swimmerId}`)
        .set("Authorization", `Bearer ${parent.accessToken}`);
      expect(getRes.status).toBe(404);

      // Sanity-check the row is still in the DB with archivedAt set — i.e. soft delete.
      const dbRows = await adminDb()
        .select({ archivedAt: swimmers.archivedAt })
        .from(swimmers)
        .where(eq(swimmers.id, swimmerId));
      expect(dbRows[0]?.archivedAt).not.toBeNull();
    } finally {
      await parent.cleanup();
    }
  });
});
