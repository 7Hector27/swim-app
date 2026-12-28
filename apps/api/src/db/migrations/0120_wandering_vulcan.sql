ALTER TABLE "evaluation_drafts" ADD COLUMN "lesson_id" uuid;--> statement-breakpoint
ALTER TABLE "evaluation_sessions" ADD COLUMN "lesson_id" uuid;--> statement-breakpoint
ALTER TABLE "lesson_swimmers" ADD COLUMN "eval_skipped_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "evaluation_drafts" ADD CONSTRAINT "evaluation_drafts_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "evaluation_sessions" ADD CONSTRAINT "evaluation_sessions_lesson_id_lessons_id_fk" FOREIGN KEY ("lesson_id") REFERENCES "public"."lessons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "evaluation_sessions_lesson_id_idx" ON "evaluation_sessions" USING btree ("lesson_id") WHERE "evaluation_sessions"."lesson_id" IS NOT NULL;
