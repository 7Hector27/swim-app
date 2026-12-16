CREATE TABLE "pool_closures" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"location_id" uuid NOT NULL,
	"start_date" date NOT NULL,
	"end_date" date NOT NULL,
	"note" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "pool_closures_end_on_or_after_start" CHECK ("pool_closures"."end_date" >= "pool_closures"."start_date"),
	CONSTRAINT "pool_closures_note_length" CHECK ("pool_closures"."note" IS NULL OR char_length("pool_closures"."note") <= 500)
);
--> statement-breakpoint
ALTER TABLE "pool_closures" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "pool_closures" ADD CONSTRAINT "pool_closures_location_id_lesson_locations_id_fk" FOREIGN KEY ("location_id") REFERENCES "public"."lesson_locations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "pool_closures_location_dates_idx" ON "pool_closures" USING btree ("location_id","start_date","end_date");