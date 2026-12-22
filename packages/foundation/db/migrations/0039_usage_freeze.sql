CREATE TABLE "usage_freeze_change" (
	"change_id" uuid PRIMARY KEY NOT NULL,
	"account_id" uuid,
	"version" integer NOT NULL,
	"frozen" boolean NOT NULL,
	"operator_id" text NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_freeze_change_version_unique" UNIQUE NULLS NOT DISTINCT("account_id","version"),
	CONSTRAINT "usage_freeze_change_version_check" CHECK ("usage_freeze_change"."version" > 0),
	CONSTRAINT "usage_freeze_change_operator_check" CHECK (octet_length("operator_id") between 1 and 256),
	CONSTRAINT "usage_freeze_change_reason_check" CHECK (octet_length("reason") between 1 and 1024)
);
--> statement-breakpoint
ALTER TABLE "usage_freeze_change" ADD CONSTRAINT "usage_freeze_change_account_id_usage_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "usage_account" DROP COLUMN "enabled";--> statement-breakpoint
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON "usage_freeze_change" FROM PUBLIC, "game_runtime";
