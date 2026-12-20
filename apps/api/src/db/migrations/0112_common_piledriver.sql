ALTER TABLE "households" ADD COLUMN "usual_group_size" integer;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "always_charge_one_kid_rate" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "households" ADD COLUMN "allow_four_kid_lessons" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "households" ADD CONSTRAINT "usual_group_size_valid" CHECK ("households"."usual_group_size" IS NULL OR ("households"."usual_group_size" BETWEEN 1 AND 4));