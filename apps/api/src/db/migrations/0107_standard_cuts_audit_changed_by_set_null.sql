ALTER TABLE "standard_cuts_audit" DROP CONSTRAINT "standard_cuts_audit_changed_by_profiles_id_fk";
--> statement-breakpoint
ALTER TABLE "standard_cuts_audit" ADD CONSTRAINT "standard_cuts_audit_changed_by_profiles_id_fk" FOREIGN KEY ("changed_by") REFERENCES "public"."profiles"("id") ON DELETE set null ON UPDATE no action;