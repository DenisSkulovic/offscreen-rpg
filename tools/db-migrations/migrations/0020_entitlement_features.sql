CREATE TABLE "entitlement_change" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"feature" text NOT NULL,
	"version" integer NOT NULL,
	"previous_held" boolean,
	"previous_limit" integer,
	"held" boolean NOT NULL,
	"daily_limit" integer,
	"operator_id" text NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlement_change_version_key" UNIQUE("user_id","feature","version")
);
--> statement-breakpoint
CREATE TABLE "entitlement_feature" (
	"user_id" text NOT NULL,
	"feature" text NOT NULL,
	"held" boolean NOT NULL,
	"daily_limit" integer,
	"version" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "entitlement_feature_pkey" PRIMARY KEY("user_id","feature"),
	CONSTRAINT "entitlement_feature_feature_check" CHECK (feature in ('live_writing', 'daily_steps')),
	CONSTRAINT "entitlement_feature_daily_limit_check" CHECK ("entitlement_feature"."daily_limit" between 0 and 100000),
	CONSTRAINT "entitlement_feature_version_check" CHECK ("entitlement_feature"."version" >= 1)
);
--> statement-breakpoint
DROP INDEX "usage_operation_account_idx";--> statement-breakpoint
ALTER TABLE "entitlement_change" ADD CONSTRAINT "entitlement_change_feature_fkey" FOREIGN KEY ("user_id","feature") REFERENCES "public"."entitlement_feature"("user_id","feature") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "usage_operation_account_idx" ON "usage_operation" USING btree ("account_id","opened_day");