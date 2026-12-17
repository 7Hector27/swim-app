CREATE TABLE "swimmer_claim_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"swimmer_id" uuid NOT NULL,
	"token_hash" text NOT NULL,
	"created_by" uuid NOT NULL,
	"expires_at" timestamp with time zone DEFAULT now() + interval '72 hours' NOT NULL,
	"revoked_at" timestamp with time zone,
	"accepted_at" timestamp with time zone,
	"accepted_by" uuid,
	"accepted_into" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "swimmer_claim_links_token_hash_unique" UNIQUE("token_hash"),
	CONSTRAINT "swimmer_claim_links_not_both_revoked_and_accepted" CHECK (NOT ("swimmer_claim_links"."revoked_at" IS NOT NULL AND "swimmer_claim_links"."accepted_at" IS NOT NULL)),
	CONSTRAINT "swimmer_claim_links_accepted_into_consistent" CHECK (("swimmer_claim_links"."accepted_at" IS NULL) = ("swimmer_claim_links"."accepted_into" IS NULL))
);
--> statement-breakpoint
ALTER TABLE "swimmer_claim_links" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "swimmer_claim_links" ADD CONSTRAINT "swimmer_claim_links_swimmer_id_swimmers_id_fk" FOREIGN KEY ("swimmer_id") REFERENCES "public"."swimmers"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swimmer_claim_links" ADD CONSTRAINT "swimmer_claim_links_created_by_profiles_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swimmer_claim_links" ADD CONSTRAINT "swimmer_claim_links_accepted_by_profiles_id_fk" FOREIGN KEY ("accepted_by") REFERENCES "public"."profiles"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "swimmer_claim_links" ADD CONSTRAINT "swimmer_claim_links_accepted_into_households_id_fk" FOREIGN KEY ("accepted_into") REFERENCES "public"."households"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "swimmer_claim_links_one_live_per_swimmer" ON "swimmer_claim_links" USING btree ("swimmer_id") WHERE "swimmer_claim_links"."revoked_at" IS NULL AND "swimmer_claim_links"."accepted_at" IS NULL;