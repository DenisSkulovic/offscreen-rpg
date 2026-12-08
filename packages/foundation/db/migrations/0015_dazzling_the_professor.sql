CREATE SCHEMA "admin";
--> statement-breakpoint
CREATE TABLE "admin"."access_audit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"observed_at" timestamp with time zone DEFAULT clock_timestamp() NOT NULL,
	"actor_user_id" text NOT NULL,
	"environment" text NOT NULL,
	"action" text NOT NULL,
	"purpose" text NOT NULL,
	"outcome" text NOT NULL,
	"designation_id" uuid NOT NULL,
	"subject_user_id" text,
	"correlation_id" uuid NOT NULL,
	"coverage" text NOT NULL,
	CONSTRAINT "access_audit_actor_check" CHECK (octet_length("admin"."access_audit"."actor_user_id") between 1 and 256),
	CONSTRAINT "access_audit_subject_check" CHECK ("admin"."access_audit"."subject_user_id" is null or octet_length("admin"."access_audit"."subject_user_id") between 1 and 256),
	CONSTRAINT "access_audit_environment_check" CHECK ("admin"."access_audit"."environment" ~ '^offscreen-[0-9a-f]{16}$'),
	CONSTRAINT "access_audit_purpose_check" CHECK ("admin"."access_audit"."purpose" = 'local-development-administration'),
	CONSTRAINT "access_audit_action_check" CHECK ("admin"."access_audit"."action" in ('account.summary.read', 'account.usage.read', 'account.allowance.set')),
	CONSTRAINT "access_audit_shape_check" CHECK (("admin"."access_audit"."outcome" = 'disclosure-authorized' and "admin"."access_audit"."coverage" = 'subject'
          and "admin"."access_audit"."subject_user_id" is not null
          and "admin"."access_audit"."action" in ('account.summary.read', 'account.usage.read'))
        or ("admin"."access_audit"."outcome" = 'disclosure-authorized' and "admin"."access_audit"."coverage" = 'empty-list'
          and "admin"."access_audit"."subject_user_id" is null and "admin"."access_audit"."action" = 'account.summary.read')
        or ("admin"."access_audit"."outcome" = 'mutation-authorized' and "admin"."access_audit"."coverage" = 'subject'
          and "admin"."access_audit"."subject_user_id" is not null and "admin"."access_audit"."action" = 'account.allowance.set')
        or ("admin"."access_audit"."outcome" = 'denied' and "admin"."access_audit"."coverage" = 'denial'
          and "admin"."access_audit"."subject_user_id" is null))
);
--> statement-breakpoint
CREATE INDEX "access_audit_actor_time_index" ON "admin"."access_audit" USING btree ("actor_user_id","observed_at");--> statement-breakpoint
CREATE INDEX "access_audit_time_index" ON "admin"."access_audit" USING btree ("observed_at");
--> statement-breakpoint
REVOKE ALL PRIVILEGES ON SCHEMA "admin" FROM PUBLIC, "game_runtime";--> statement-breakpoint
REVOKE ALL PRIVILEGES ON TABLE "admin"."access_audit" FROM PUBLIC, "game_runtime";--> statement-breakpoint
GRANT USAGE ON SCHEMA "admin" TO "game_runtime";--> statement-breakpoint
GRANT INSERT ON TABLE "admin"."access_audit" TO "game_runtime";