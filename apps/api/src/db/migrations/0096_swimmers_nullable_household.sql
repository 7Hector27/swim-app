ALTER TABLE "swimmers" DROP CONSTRAINT "public_consent_required";--> statement-breakpoint
ALTER TABLE "swimmers" ALTER COLUMN "household_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "swimmers" ADD COLUMN "coach_created_by" uuid;--> statement-breakpoint
ALTER TABLE "swimmers" ADD CONSTRAINT "swimmers_coach_created_by_profiles_id_fk" FOREIGN KEY ("coach_created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "swimmers_unlinked_idx" ON "swimmers" USING btree ("coach_created_by") WHERE "swimmers"."household_id" IS NULL AND "swimmers"."archived_at" IS NULL;--> statement-breakpoint
ALTER TABLE "swimmers" ADD CONSTRAINT "household_or_creator_required" CHECK ("swimmers"."household_id" IS NOT NULL OR "swimmers"."coach_created_by" IS NOT NULL);--> statement-breakpoint
ALTER TABLE "swimmers" ADD CONSTRAINT "public_consent_required" CHECK (NOT "swimmers"."is_public" OR ("swimmers"."public_consent_at" IS NOT NULL AND "swimmers"."public_consent_by" IS NOT NULL AND "swimmers"."household_id" IS NOT NULL));