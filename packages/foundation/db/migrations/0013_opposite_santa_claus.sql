CREATE TABLE "story_diagnostic_access" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" text NOT NULL,
	"story_id" uuid NOT NULL,
	"attempt_id" uuid,
	"object" text,
	"action" text NOT NULL,
	"purpose" text NOT NULL,
	"outcome" text NOT NULL,
	"request_correlation" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_diagnostic_access_actor_user_id_check" CHECK (char_length(actor_user_id) between 1 and 256),
	CONSTRAINT "story_diagnostic_access_bounds_check" CHECK ((object is null or char_length(object) between 1 and 256) and char_length(action) between 1 and 64 and char_length(purpose) between 1 and 64 and char_length(outcome) between 1 and 64 and char_length(request_correlation) between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "story_diagnostic_designation" (
	"story_id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"granted_by" text NOT NULL,
	"purpose" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expires_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	CONSTRAINT "story_diagnostic_designation_self_grant_check" CHECK (granted_by = user_id),
	CONSTRAINT "story_diagnostic_designation_user_id_check" CHECK (char_length(user_id) between 1 and 256),
	CONSTRAINT "story_diagnostic_designation_purpose_check" CHECK (purpose = 'development-inspection'),
	CONSTRAINT "story_diagnostic_designation_expiry_check" CHECK (expires_at is null or expires_at > created_at),
	CONSTRAINT "story_diagnostic_designation_revoked_check" CHECK (revoked_at is null or revoked_at >= created_at)
);
--> statement-breakpoint
ALTER TABLE "story_diagnostic_designation" ADD CONSTRAINT "story_diagnostic_designation_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "story_diagnostic_access_story_id_created_at_idx" ON "story_diagnostic_access" USING btree ("story_id","created_at");--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "public"."story_diagnostic_access" FROM "game_runtime";