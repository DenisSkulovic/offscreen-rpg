-- Usage's ledger replaces the lane, policy and observation custody tables (USG-REQ-02).
-- The old tables move whole to the usage_archive schema, so no record is deleted. Their
-- accounts, current limits, operations and attempts are copied into the new tables under the
-- same ids, so Story Play's usage_operation_id and usage_attempt_id references stay valid.
-- A row that cannot be copied exactly (a user with two accounts, a key too long) fails the
-- migration rather than being guessed.
CREATE SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_account" SET SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_admin_action" SET SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_attempt" SET SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_lane" SET SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_observation" SET SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_operation" SET SCHEMA "usage_archive";
--> statement-breakpoint
ALTER TABLE "usage_policy_revision" SET SCHEMA "usage_archive";
--> statement-breakpoint
CREATE TABLE "usage_account" (
	"id" uuid PRIMARY KEY NOT NULL,
	"user_id" text NOT NULL,
	"enabled" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_account_user_unique" UNIQUE("user_id"),
	CONSTRAINT "usage_account_user_check" CHECK (octet_length("user_id") between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "usage_limit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mode" text NOT NULL,
	"account_id" uuid,
	"window" text NOT NULL,
	"amount_microusd" bigint NOT NULL,
	"version" integer NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_limit_scope_unique" UNIQUE NULLS NOT DISTINCT("mode","account_id","window"),
	CONSTRAINT "usage_limit_mode_check" CHECK ("mode" in ('scripted', 'live')),
	CONSTRAINT "usage_limit_window_check" CHECK ("window" in ('lifetime', 'day')),
	CONSTRAINT "usage_limit_amount_check" CHECK ("usage_limit"."amount_microusd" >= 0),
	CONSTRAINT "usage_limit_version_check" CHECK ("usage_limit"."version" > 0)
);
--> statement-breakpoint
CREATE TABLE "usage_limit_change" (
	"change_id" uuid NOT NULL,
	"limit_id" uuid NOT NULL,
	"version" integer NOT NULL,
	"previous_microusd" bigint,
	"amount_microusd" bigint NOT NULL,
	"operator_id" text NOT NULL,
	"reason" text NOT NULL,
	"changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_limit_change_limit_id_version_pk" PRIMARY KEY("limit_id","version"),
	CONSTRAINT "usage_limit_change_change_unique" UNIQUE("change_id"),
	CONSTRAINT "usage_limit_change_operator_check" CHECK (octet_length("operator_id") between 1 and 256),
	CONSTRAINT "usage_limit_change_reason_check" CHECK (octet_length("reason") between 1 and 1024)
);
--> statement-breakpoint
CREATE TABLE "usage_total" (
	"mode" text NOT NULL,
	"account_id" uuid,
	"day" date,
	"settled_microusd" bigint NOT NULL,
	"held_microusd" bigint NOT NULL,
	CONSTRAINT "usage_total_scope_unique" UNIQUE NULLS NOT DISTINCT("mode","account_id","day"),
	CONSTRAINT "usage_total_mode_check" CHECK ("mode" in ('scripted', 'live')),
	CONSTRAINT "usage_total_amounts_check" CHECK ("usage_total"."settled_microusd" >= 0 and "usage_total"."held_microusd" >= 0 and ("usage_total"."day" is null or "usage_total"."held_microusd" = 0))
);
--> statement-breakpoint
CREATE TABLE "usage_operation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"task_key" text NOT NULL,
	"mode" text NOT NULL,
	"account_id" uuid NOT NULL,
	"cap_microusd" bigint NOT NULL,
	"max_attempts" integer NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"actor_id" text NOT NULL,
	"purpose" text NOT NULL,
	"story_id" text,
	"execution" text,
	"opened_at" timestamp with time zone DEFAULT now() NOT NULL,
	"opened_day" date NOT NULL,
	"closed_at" timestamp with time zone,
	"outcome" text,
	"settled_microusd" bigint NOT NULL,
	"reserved_microusd" bigint NOT NULL,
	"attempt_count" integer NOT NULL,
	CONSTRAINT "usage_operation_task_unique" UNIQUE("task_key"),
	CONSTRAINT "usage_operation_mode_check" CHECK ("mode" in ('scripted', 'live')),
	CONSTRAINT "usage_operation_task_check" CHECK (octet_length("task_key") between 1 and 256),
	CONSTRAINT "usage_operation_actor_check" CHECK (octet_length("actor_id") between 1 and 256),
	CONSTRAINT "usage_operation_purpose_check" CHECK (octet_length("purpose") between 1 and 256),
	CONSTRAINT "usage_operation_story_check" CHECK ("usage_operation"."story_id" is null or octet_length("story_id") between 1 and 256),
	CONSTRAINT "usage_operation_execution_check" CHECK ("usage_operation"."execution" is null or octet_length("execution") between 1 and 256),
	CONSTRAINT "usage_operation_cap_check" CHECK ("usage_operation"."cap_microusd" > 0),
	CONSTRAINT "usage_operation_attempts_check" CHECK ("usage_operation"."max_attempts" between 1 and 1000 and "usage_operation"."attempt_count" between 0 and "usage_operation"."max_attempts"),
	CONSTRAINT "usage_operation_close_check" CHECK (("usage_operation"."closed_at" is null) = ("usage_operation"."outcome" is null) and ("usage_operation"."outcome" is null or "outcome" in ('delivered', 'failed'))),
	CONSTRAINT "usage_operation_amounts_check" CHECK ("usage_operation"."settled_microusd" >= 0 and "usage_operation"."reserved_microusd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"operation_id" uuid NOT NULL,
	"attempt_key" text NOT NULL,
	"source" text NOT NULL,
	"provider" text NOT NULL,
	"item" text NOT NULL,
	"amount_microusd" bigint NOT NULL,
	"state" text NOT NULL,
	"effect_id" text,
	"cost_usd" numeric,
	"cost_microusd" bigint,
	"measurements" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"authorized_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	CONSTRAINT "usage_attempt_key_unique" UNIQUE("operation_id","attempt_key"),
	CONSTRAINT "usage_attempt_effect_unique" UNIQUE("provider","effect_id"),
	CONSTRAINT "usage_attempt_key_check" CHECK (octet_length("attempt_key") between 1 and 256),
	CONSTRAINT "usage_attempt_source_check" CHECK (octet_length("source") between 1 and 256),
	CONSTRAINT "usage_attempt_provider_check" CHECK (octet_length("provider") between 1 and 256),
	CONSTRAINT "usage_attempt_item_check" CHECK (octet_length("item") between 1 and 256),
	CONSTRAINT "usage_attempt_effect_check" CHECK ("usage_attempt"."effect_id" is null or octet_length("effect_id") between 1 and 256),
	CONSTRAINT "usage_attempt_state_check" CHECK ("state" in ('reserved', 'authorized', 'settled', 'released')),
	CONSTRAINT "usage_attempt_amount_check" CHECK ("usage_attempt"."amount_microusd" >= 0),
	CONSTRAINT "usage_attempt_settled_check" CHECK (("usage_attempt"."state" = 'settled') = ("usage_attempt"."cost_microusd" is not null) and ("usage_attempt"."cost_usd" is null) = ("usage_attempt"."cost_microusd" is null))
);
--> statement-breakpoint
CREATE TABLE "usage_settlement" (
	"id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"effect_id" text,
	"cost_usd" numeric,
	"measurements" jsonb,
	"reporter" text NOT NULL,
	"reason" text,
	"recorded_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "usage_settlement_kind_check" CHECK ("kind" in ('charged', 'not_charged', 'unknown')),
	CONSTRAINT "usage_settlement_reporter_check" CHECK (octet_length("reporter") between 1 and 256),
	CONSTRAINT "usage_settlement_reason_check" CHECK ("usage_settlement"."reason" is null or octet_length("reason") between 1 and 1024)
);
--> statement-breakpoint
CREATE TABLE "usage_flag" (
	"attempt_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"raised_at" timestamp with time zone DEFAULT now() NOT NULL,
	"resolved_at" timestamp with time zone,
	"resolved_by" text,
	"reason" text,
	CONSTRAINT "usage_flag_attempt_id_kind_pk" PRIMARY KEY("attempt_id","kind"),
	CONSTRAINT "usage_flag_kind_check" CHECK ("kind" in ('unknown_outcome', 'overrun', 'effect_conflict', 'amount_conflict')),
	CONSTRAINT "usage_flag_resolution_check" CHECK (("usage_flag"."resolved_at" is null) = ("usage_flag"."resolved_by" is null))
);
--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_operation_id_usage_operation_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."usage_operation"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_flag" ADD CONSTRAINT "usage_flag_attempt_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."usage_attempt"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_account_id_usage_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_limit_change" ADD CONSTRAINT "usage_limit_change_limit_id_usage_limit_id_fk" FOREIGN KEY ("limit_id") REFERENCES "public"."usage_limit"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_account_id_usage_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_attempt_id_usage_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."usage_attempt"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_total" ADD CONSTRAINT "usage_total_account_id_usage_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "usage_operation_account_idx" ON "usage_operation" USING btree ("account_id");
--> statement-breakpoint
CREATE INDEX "usage_operation_open_idx" ON "usage_operation" USING btree ("mode") WHERE closed_at is null;
--> statement-breakpoint
CREATE INDEX "usage_attempt_authorized_idx" ON "usage_attempt" USING btree ("operation_id") WHERE state = 'authorized';
--> statement-breakpoint
CREATE INDEX "usage_settlement_attempt_idx" ON "usage_settlement" USING btree ("attempt_id");
--> statement-breakpoint
INSERT INTO "usage_account" ("id", "user_id", "enabled", "created_at")
SELECT "id", "owner_user_id", "enabled", "created_at" FROM "usage_archive"."usage_account";
--> statement-breakpoint
WITH "latest" AS (
  SELECT DISTINCT ON ("lane_id", "scope_kind", "scope_key") *
  FROM "usage_archive"."usage_policy_revision"
  WHERE "scope_kind" IN ('platform', 'account')
  ORDER BY "lane_id", "scope_kind", "scope_key", "revision" DESC
), "rules" AS (
  SELECT "lane"."transport" AS "mode",
    CASE WHEN "p"."scope_kind" = 'account' THEN "p"."scope_key"::uuid END AS "account_id",
    CASE "r" -> 'window' ->> 'kind' WHEN 'lifetime' THEN 'lifetime' WHEN 'local_day' THEN 'day' END AS "window",
    ("r" ->> 'limitMicrousd')::bigint AS "amount"
  FROM "latest" "p"
  JOIN "usage_archive"."usage_lane" "lane" ON "lane"."id" = "p"."lane_id",
    jsonb_array_elements("p"."rules") "r"
  WHERE "r" -> 'selector' IS NULL
)
INSERT INTO "usage_limit" ("id", "mode", "account_id", "window", "amount_microusd", "version")
SELECT gen_random_uuid(), "mode", "account_id", "window", min("amount"), 1
FROM "rules" WHERE "window" IS NOT NULL
GROUP BY "mode", "account_id", "window";
--> statement-breakpoint
INSERT INTO "usage_limit_change" ("change_id", "limit_id", "version", "previous_microusd", "amount_microusd", "operator_id", "reason")
SELECT md5('usage-limit-change/' || "id")::uuid, "id", 1, NULL, "amount_microusd", 'migration-0019', 'the lowest unfiltered limit of its window in the latest usage_archive.usage_policy_revision'
FROM "usage_limit";
--> statement-breakpoint
INSERT INTO "usage_operation" ("id", "task_key", "mode", "account_id", "cap_microusd", "max_attempts", "deadline", "actor_id", "purpose", "story_id", "execution", "opened_at", "opened_day", "closed_at", "outcome", "settled_microusd", "reserved_microusd", "attempt_count")
SELECT "o"."id", "o"."task_namespace" || '/' || "o"."task_id", "lane"."transport", "o"."account_id",
  "o"."cap_microusd", "o"."max_physical_dispatches", "o"."expires_at", "o"."actor_id", "o"."purpose", "o"."story_id",
  CASE WHEN "o"."run_id" IS NOT NULL THEN
    '[' || to_json("o"."run_namespace")::text || ',' || to_json("o"."run_workflow_id")::text || ',' || to_json("o"."run_id")::text || ']'
  END,
  "o"."created_at", ("o"."created_at" AT TIME ZONE 'Europe/Vilnius')::date,
  "o"."closed_to_new_at", CASE WHEN "o"."closed_to_new_at" IS NOT NULL THEN 'delivered' END,
  coalesce("a"."settled", 0), coalesce("a"."reserved", 0), coalesce("a"."attempts", 0)
FROM "usage_archive"."usage_operation" "o"
JOIN "usage_archive"."usage_lane" "lane" ON "lane"."id" = "o"."lane_id"
LEFT JOIN (
  SELECT "operation_id",
    sum(ceil(coalesce("actual_usd", 0) * 1000000)) FILTER (WHERE "state" = 'settled')::bigint AS "settled",
    sum("reserved_microusd") FILTER (WHERE "state" IN ('reserved', 'dispatch_committed', 'uncertain'))::bigint AS "reserved",
    count(*)::integer AS "attempts"
  FROM "usage_archive"."usage_attempt" GROUP BY "operation_id"
) "a" ON "a"."operation_id" = "o"."id";
--> statement-breakpoint
INSERT INTO "usage_attempt" ("id", "operation_id", "attempt_key", "source", "provider", "item", "amount_microusd", "state", "effect_id", "cost_usd", "cost_microusd", "measurements", "created_at", "authorized_at", "ended_at")
SELECT "t"."id", "t"."operation_id", "t"."physical_dispatch_key", 'llm', "o"."provider_id", "o"."model_id", "t"."reserved_microusd",
  CASE WHEN "t"."state" IN ('dispatch_committed', 'uncertain') THEN 'authorized' ELSE "t"."state" END,
  CASE WHEN "t"."state" IN ('settled', 'dispatch_committed', 'uncertain') AND "t"."effect_rank" = 1 THEN "t"."provider_effect_id" END,
  CASE WHEN "t"."state" = 'settled' THEN coalesce("t"."actual_usd", 0) END,
  CASE WHEN "t"."state" = 'settled' THEN ceil(coalesce("t"."actual_usd", 0) * 1000000)::bigint END,
  (SELECT jsonb_object_agg("m" ->> 'name', ("m" ->> 'value')::bigint)
   FROM "usage_archive"."usage_observation" "f", jsonb_array_elements("f"."evidence" -> 'measurements') "m"
   WHERE "f"."id" = "t"."final_observation_id" AND "m" ->> 'state' = 'known' AND "m" ->> 'value' ~ '^[0-9]{1,15}$'),
  "t"."created_at", "t"."dispatch_committed_at", "t"."finalized_at"
FROM (
  SELECT "x".*, row_number() OVER (
    PARTITION BY "p"."provider_id", "x"."provider_effect_id"
    ORDER BY ("x"."state" = 'settled') DESC, "x"."created_at", "x"."id") AS "effect_rank"
  FROM "usage_archive"."usage_attempt" "x"
  JOIN "usage_archive"."usage_operation" "p" ON "p"."id" = "x"."operation_id"
) "t"
JOIN "usage_archive"."usage_operation" "o" ON "o"."id" = "t"."operation_id";
--> statement-breakpoint
INSERT INTO "usage_flag" ("attempt_id", "kind")
SELECT "id", 'unknown_outcome' FROM "usage_archive"."usage_attempt" WHERE "state" = 'uncertain'
UNION ALL
SELECT "id", 'overrun' FROM "usage_attempt" WHERE "cost_microusd" > "amount_microusd";
--> statement-breakpoint
INSERT INTO "usage_total" ("mode", "account_id", "day", "settled_microusd", "held_microusd")
SELECT "o"."mode", "v"."account_id", "v"."day", sum("v"."settled"), sum("v"."held")
FROM (
  SELECT "mode", "account_id", "opened_day", "settled_microusd",
    CASE WHEN "outcome" = 'failed' THEN 0 ELSE "settled_microusd" END AS "account_settled",
    CASE WHEN "closed_at" IS NULL THEN greatest("cap_microusd" - "settled_microusd" - "reserved_microusd", 0) + "reserved_microusd"
      ELSE "reserved_microusd" END AS "op_held"
  FROM "usage_operation"
) "o",
LATERAL (VALUES
  (NULL::uuid, NULL::date, "o"."settled_microusd", "o"."op_held"),
  (NULL::uuid, "o"."opened_day", "o"."settled_microusd", 0::bigint),
  ("o"."account_id", NULL::date, "o"."account_settled", "o"."op_held"),
  ("o"."account_id", "o"."opened_day", "o"."account_settled", 0::bigint)
) AS "v"("account_id", "day", "settled", "held")
GROUP BY "o"."mode", "v"."account_id", "v"."day";
--> statement-breakpoint
-- Nothing in Usage is deleted, and its change records are only ever added (USG-39).
REVOKE DELETE, TRUNCATE ON "usage_account", "usage_limit", "usage_limit_change", "usage_total", "usage_operation", "usage_attempt", "usage_settlement", "usage_flag" FROM PUBLIC, "game_runtime";
--> statement-breakpoint
REVOKE UPDATE ON "usage_limit_change", "usage_settlement" FROM PUBLIC, "game_runtime";
--> statement-breakpoint
-- Limits are set only by the local Admin allowance login and the migrator's provisioning scripts; the
-- ordinary runtime login reads them and never writes them (Admin credential isolation).
REVOKE INSERT, UPDATE ON "usage_limit", "usage_limit_change" FROM PUBLIC, "game_runtime";
