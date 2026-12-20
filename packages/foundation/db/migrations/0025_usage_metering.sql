-- Usage metering (USG-D02). Hand-written parts of this migration, the rest is generated:
-- the preconditions, the data carry and its assertion, the order of the statements (the new
-- tables and columns first, the old ones dropped only after the carry), the default of the new
-- `kind` column while old rows are carried, and the grants. One transaction; any failed
-- precondition or assertion aborts it whole. Costs, effect ids, settlements and flags are untouched.
DO $$
DECLARE
	open_operations integer;
	multi_route integer;
	unmapped text;
BEGIN
	SELECT count(*) INTO open_operations FROM "usage_operation" WHERE "closed_at" IS NULL;
	IF open_operations > 0 THEN
		RAISE EXCEPTION 'usage metering: % operation(s) are still open; settle or close them before this migration runs', open_operations;
	END IF;
	SELECT count(*) INTO multi_route FROM (
		SELECT "operation_id" FROM "usage_attempt" GROUP BY "operation_id"
		HAVING count(DISTINCT ("source", "provider", "item")) > 1
	) "m";
	IF multi_route > 0 THEN
		RAISE EXCEPTION 'usage metering: % operation(s) have attempts on more than one route; the owner decides how to allocate them', multi_route;
	END IF;
	-- The frozen provider mapping: live openai -> openrouter, scripted e2e-provider -> scripted.
	SELECT string_agg("a"."id"::text, ', ' ORDER BY "a"."id") INTO unmapped
	FROM "usage_attempt" "a" JOIN "usage_operation" "o" ON "o"."id" = "a"."operation_id"
	WHERE NOT (("o"."mode" = 'live' AND "a"."provider" = 'openai') OR ("o"."mode" = 'scripted' AND "a"."provider" = 'e2e-provider'));
	IF unmapped IS NOT NULL THEN
		RAISE EXCEPTION 'usage metering: attempts with a provider outside the frozen mapping: %', unmapped;
	END IF;
END $$;
--> statement-breakpoint
CREATE TABLE "usage_allocation" (
	"operation_id" uuid NOT NULL,
	"source" text NOT NULL,
	"provider" text NOT NULL,
	"item" text NOT NULL,
	"cap_microusd" bigint NOT NULL,
	"settled_microusd" bigint NOT NULL,
	"reserved_microusd" bigint NOT NULL,
	CONSTRAINT "usage_allocation_operation_id_source_provider_item_pk" PRIMARY KEY("operation_id","source","provider","item"),
	CONSTRAINT "usage_allocation_source_check" CHECK (octet_length("source") between 1 and 256),
	CONSTRAINT "usage_allocation_provider_check" CHECK (octet_length("provider") between 1 and 256),
	CONSTRAINT "usage_allocation_item_check" CHECK (octet_length("item") between 1 and 256),
	CONSTRAINT "usage_allocation_cap_check" CHECK ("usage_allocation"."cap_microusd" > 0),
	CONSTRAINT "usage_allocation_amounts_check" CHECK ("usage_allocation"."settled_microusd" >= 0 and "usage_allocation"."reserved_microusd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_limit_window" (
	"limit_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"settled_microusd" bigint NOT NULL,
	CONSTRAINT "usage_limit_window_limit_id_starts_at_pk" PRIMARY KEY("limit_id","starts_at"),
	CONSTRAINT "usage_limit_window_span_check" CHECK ("usage_limit_window"."ends_at" > "usage_limit_window"."starts_at"),
	CONSTRAINT "usage_limit_window_amount_check" CHECK ("usage_limit_window"."settled_microusd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_meter" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mode" text NOT NULL,
	"account_id" uuid,
	"source" text,
	"provider" text,
	"item" text,
	"scope_key" text GENERATED ALWAYS AS (coalesce(source, '') || chr(31) || coalesce(provider, '') || chr(31) || coalesce(item, '')) STORED,
	"settled_microusd" bigint NOT NULL,
	"held_microusd" bigint NOT NULL,
	CONSTRAINT "usage_meter_scope_unique" UNIQUE NULLS NOT DISTINCT("mode","account_id","source","provider","item"),
	CONSTRAINT "usage_meter_mode_check" CHECK ("mode" in ('scripted', 'live')),
	CONSTRAINT "usage_meter_shape_check" CHECK (item is null or (source is not null and provider is not null)),
	CONSTRAINT "usage_meter_source_check" CHECK ("source" is null or (octet_length("source") between 1 and 256 and position(chr(31) in "source") = 0)),
	CONSTRAINT "usage_meter_provider_check" CHECK ("provider" is null or (octet_length("provider") between 1 and 256 and position(chr(31) in "provider") = 0)),
	CONSTRAINT "usage_meter_item_check" CHECK ("item" is null or (octet_length("item") between 1 and 256 and position(chr(31) in "item") = 0)),
	CONSTRAINT "usage_meter_amounts_check" CHECK ("usage_meter"."settled_microusd" >= 0 and "usage_meter"."held_microusd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_meter_day" (
	"meter_id" uuid NOT NULL,
	"day" date NOT NULL,
	"settled_microusd" bigint NOT NULL,
	CONSTRAINT "usage_meter_day_meter_id_day_pk" PRIMARY KEY("meter_id","day"),
	CONSTRAINT "usage_meter_day_amount_check" CHECK ("usage_meter_day"."settled_microusd" >= 0)
);
--> statement-breakpoint
CREATE TABLE "usage_operation_window" (
	"operation_id" uuid NOT NULL,
	"limit_id" uuid NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	CONSTRAINT "usage_operation_window_operation_id_limit_id_pk" PRIMARY KEY("operation_id","limit_id")
);
--> statement-breakpoint
ALTER TABLE "usage_limit" DROP CONSTRAINT "usage_limit_scope_unique";
--> statement-breakpoint
ALTER TABLE "usage_limit" DROP CONSTRAINT "usage_limit_window_check";
--> statement-breakpoint
ALTER TABLE "usage_operation" DROP CONSTRAINT "usage_operation_amounts_check";
--> statement-breakpoint
ALTER TABLE "usage_limit_change" ALTER COLUMN "amount_microusd" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "usage_operation" ALTER COLUMN "opened_at" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD COLUMN "host" text;
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD COLUMN "source" text;
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD COLUMN "provider" text;
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD COLUMN "item" text;
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD COLUMN "duration_minutes" integer;
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD COLUMN "retired_at" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "usage_limit_change" ADD COLUMN "kind" text DEFAULT 'set' NOT NULL;
--> statement-breakpoint
ALTER TABLE "usage_limit_change" ALTER COLUMN "kind" DROP DEFAULT;
--> statement-breakpoint
ALTER TABLE "usage_allocation" ADD CONSTRAINT "usage_allocation_operation_id_usage_operation_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."usage_operation"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_limit_window" ADD CONSTRAINT "usage_limit_window_limit_id_usage_limit_id_fk" FOREIGN KEY ("limit_id") REFERENCES "public"."usage_limit"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_meter" ADD CONSTRAINT "usage_meter_account_id_usage_account_id_fk" FOREIGN KEY ("account_id") REFERENCES "public"."usage_account"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_meter_day" ADD CONSTRAINT "usage_meter_day_meter_id_usage_meter_id_fk" FOREIGN KEY ("meter_id") REFERENCES "public"."usage_meter"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_operation_window" ADD CONSTRAINT "usage_operation_window_operation_id_usage_operation_id_fk" FOREIGN KEY ("operation_id") REFERENCES "public"."usage_operation"("id") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_operation_window" ADD CONSTRAINT "usage_operation_window_window_fk" FOREIGN KEY ("limit_id","starts_at") REFERENCES "public"."usage_limit_window"("limit_id","starts_at") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "usage_meter_scope_key_idx" ON "usage_meter" USING btree ("mode","account_id","scope_key");
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_scope_unique" UNIQUE NULLS NOT DISTINCT("mode","account_id","source","provider","item","window","duration_minutes");
--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_host_check" CHECK ("usage_attempt"."host" is null or octet_length("host") between 1 and 256);
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_shape_check" CHECK (item is null or (source is not null and provider is not null));
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_source_check" CHECK ("source" is null or (octet_length("source") between 1 and 256 and position(chr(31) in "source") = 0));
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_provider_check" CHECK ("provider" is null or (octet_length("provider") between 1 and 256 and position(chr(31) in "provider") = 0));
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_item_check" CHECK ("item" is null or (octet_length("item") between 1 and 256 and position(chr(31) in "item") = 0));
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_duration_check" CHECK (("usage_limit"."window" = 'elapsed') = ("usage_limit"."duration_minutes" is not null) and ("usage_limit"."duration_minutes" is null or "usage_limit"."duration_minutes" between 60 and 527040));
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_elapsed_payer_check" CHECK ("usage_limit"."window" <> 'elapsed' or "usage_limit"."account_id" is not null);
--> statement-breakpoint
ALTER TABLE "usage_limit" ADD CONSTRAINT "usage_limit_window_check" CHECK ("window" in ('lifetime', 'day', 'week', 'month', 'elapsed'));
--> statement-breakpoint
ALTER TABLE "usage_limit_change" ADD CONSTRAINT "usage_limit_change_kind_check" CHECK ("kind" in ('set', 'retire'));
--> statement-breakpoint
ALTER TABLE "usage_limit_change" ADD CONSTRAINT "usage_limit_change_amount_check" CHECK (("usage_limit_change"."kind" = 'set') = ("usage_limit_change"."amount_microusd" is not null));
--> statement-breakpoint
-- Attempts: the former provider always moves to host; provider becomes the billing supplier.
UPDATE "usage_attempt" "a" SET "host" = "a"."provider",
	"provider" = CASE "o"."mode" WHEN 'live' THEN 'openrouter' ELSE 'scripted' END
FROM "usage_operation" "o" WHERE "o"."id" = "a"."operation_id";
--> statement-breakpoint
-- One allocation per operation that has attempts: the operation's cap, settled and reserved.
-- An operation with no attempts holds and settled nothing and gets none.
INSERT INTO "usage_allocation" ("operation_id", "source", "provider", "item", "cap_microusd", "settled_microusd", "reserved_microusd")
SELECT DISTINCT "a"."operation_id", "a"."source", "a"."provider", "a"."item", "o"."cap_microusd", "o"."settled_microusd", "o"."reserved_microusd"
FROM "usage_attempt" "a" JOIN "usage_operation" "o" ON "o"."id" = "a"."operation_id";
--> statement-breakpoint
-- Meters and meter days from the allocations (every operation is closed, so held is reserved).
-- One statement with a data-modifying CTE: no temporary table, so a database that revokes
-- TEMPORARY from PUBLIC migrates as well.
WITH "scoped" AS (
	SELECT "o"."mode", "payer"."account_id", "o"."opened_day" AS "day", "k"."source", "k"."provider", "k"."item",
		"payer"."settled", "a"."reserved_microusd" AS "held"
	FROM "usage_allocation" "a" JOIN "usage_operation" "o" ON "o"."id" = "a"."operation_id"
	CROSS JOIN LATERAL (VALUES
		(NULL::uuid, "a"."settled_microusd"),
		("o"."account_id", CASE WHEN "o"."outcome" = 'failed' THEN 0::bigint ELSE "a"."settled_microusd" END)
	) AS "payer"("account_id", "settled")
	CROSS JOIN LATERAL (VALUES
		(NULL::text, NULL::text, NULL::text),
		("a"."source", NULL, NULL),
		(NULL, "a"."provider", NULL),
		("a"."source", "a"."provider", NULL),
		("a"."source", "a"."provider", "a"."item")
	) AS "k"("source", "provider", "item")
), "meters" AS (
	INSERT INTO "usage_meter" ("id", "mode", "account_id", "source", "provider", "item", "settled_microusd", "held_microusd")
	SELECT gen_random_uuid(), "mode", "account_id", "source", "provider", "item", sum("settled"), sum("held")
	FROM "scoped" GROUP BY "mode", "account_id", "source", "provider", "item"
	RETURNING "id", "mode", "account_id", "source", "provider", "item"
)
INSERT INTO "usage_meter_day" ("meter_id", "day", "settled_microusd")
SELECT "m"."id", "s"."day", sum("s"."settled")
FROM "scoped" "s" JOIN "meters" "m"
	ON "m"."mode" = "s"."mode" AND "m"."account_id" IS NOT DISTINCT FROM "s"."account_id"
	AND "m"."source" IS NOT DISTINCT FROM "s"."source" AND "m"."provider" IS NOT DISTINCT FROM "s"."provider"
	AND "m"."item" IS NOT DISTINCT FROM "s"."item"
GROUP BY "m"."id", "s"."day" HAVING sum("s"."settled") <> 0;
--> statement-breakpoint
-- The all-scope meters and meter days must equal the old running totals exactly.
DO $$
DECLARE
	differing integer;
BEGIN
	SELECT count(*) INTO differing FROM (
		SELECT coalesce("t"."mode", "n"."mode") AS "mode", coalesce("t"."account_id", "n"."account_id") AS "account_id",
			coalesce("t"."settled_microusd", 0) AS "old_settled", coalesce("t"."held_microusd", 0) AS "old_held",
			coalesce("n"."settled_microusd", 0) AS "new_settled", coalesce("n"."held_microusd", 0) AS "new_held"
		FROM (SELECT * FROM "usage_total" WHERE "day" IS NULL) "t"
		FULL JOIN (SELECT * FROM "usage_meter" WHERE "source" IS NULL AND "provider" IS NULL AND "item" IS NULL) "n"
			ON "n"."mode" = "t"."mode" AND "n"."account_id" IS NOT DISTINCT FROM "t"."account_id"
	) "x" WHERE "old_settled" <> "new_settled" OR "old_held" <> "new_held";
	IF differing > 0 THEN
		RAISE EXCEPTION 'usage metering: % all-scope meter(s) differ from usage_total', differing;
	END IF;
	SELECT count(*) INTO differing FROM (
		SELECT coalesce("t"."settled_microusd", 0) AS "old_settled", coalesce("n"."settled_microusd", 0) AS "new_settled"
		FROM (SELECT * FROM "usage_total" WHERE "day" IS NOT NULL) "t"
		FULL JOIN (
			SELECT "m"."mode", "m"."account_id", "d"."day", "d"."settled_microusd" FROM "usage_meter_day" "d"
			JOIN "usage_meter" "m" ON "m"."id" = "d"."meter_id"
			WHERE "m"."source" IS NULL AND "m"."provider" IS NULL AND "m"."item" IS NULL
		) "n" ON "n"."mode" = "t"."mode" AND "n"."account_id" IS NOT DISTINCT FROM "t"."account_id" AND "n"."day" = "t"."day"
	) "x" WHERE "old_settled" <> "new_settled";
	IF differing > 0 THEN
		RAISE EXCEPTION 'usage metering: % all-scope meter day(s) differ from usage_total', differing;
	END IF;
END $$;
--> statement-breakpoint
ALTER TABLE "usage_total" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "usage_total" CASCADE;
--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_allocation_fk" FOREIGN KEY ("operation_id","source","provider","item") REFERENCES "public"."usage_allocation"("operation_id","source","provider","item") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "usage_operation" DROP COLUMN "settled_microusd";
--> statement-breakpoint
ALTER TABLE "usage_operation" DROP COLUMN "reserved_microusd";
--> statement-breakpoint
-- Nothing in Usage is deleted; the attribution of an operation to its windows is only ever added (USG-39).
REVOKE DELETE, TRUNCATE ON "usage_allocation", "usage_limit_window", "usage_meter", "usage_meter_day", "usage_operation_window" FROM PUBLIC, "game_runtime";
--> statement-breakpoint
REVOKE UPDATE ON "usage_operation_window" FROM PUBLIC, "game_runtime";
