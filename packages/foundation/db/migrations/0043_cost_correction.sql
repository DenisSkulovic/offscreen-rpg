-- USG-40, USG-74: a settlement record keeps its cost's basis, and one that moved money its place in the
-- attempt's ledger and what it added. A settled attempt's first cost is its charge; nothing was corrected
-- yet, and every later cost was only kept, as reported.
DROP INDEX "usage_settlement_attempt_idx";--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "basis" text;--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "seq" integer;--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "delta_microusd" bigint;--> statement-breakpoint
UPDATE "usage_settlement" SET "basis" = 'reported' WHERE "cost_usd" IS NOT NULL;--> statement-breakpoint
UPDATE "usage_settlement" s SET "seq" = 1, "delta_microusd" = a."cost_microusd", "basis" = a."cost_basis"
  FROM "usage_attempt" a,
       (SELECT DISTINCT ON ("attempt_id") "id" FROM "usage_settlement" WHERE "cost_usd" IS NOT NULL ORDER BY "attempt_id", "recorded_at", "id") f
 WHERE s."id" = f."id" AND a."id" = s."attempt_id" AND a."state" = 'settled';--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_seq_unique" UNIQUE("attempt_id","seq");--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_basis_check" CHECK (("usage_settlement"."basis" is null) = ("usage_settlement"."cost_usd" is null) and ("usage_settlement"."basis" is null or "basis" in ('reported', 'estimated')));--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_seq_check" CHECK (("usage_settlement"."seq" is null) = ("usage_settlement"."delta_microusd" is null) and ("usage_settlement"."seq" is null or ("usage_settlement"."seq" >= 1 and "usage_settlement"."cost_usd" is not null)));