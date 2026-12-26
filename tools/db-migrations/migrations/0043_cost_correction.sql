-- USG-40, USG-74: a settlement record keeps its cost's basis, and one that moved money its place in the
-- attempt's ledger and what it added. A settled attempt's charge is the record of its cost, else its first:
-- before 0038 a call held for a conflicting identity could have another cost recorded before it. Nothing
-- was corrected yet, and every other cost was only kept, as reported.
-- Every process that settles a call stops before this: code from before it records a cost without its
-- basis, which the new check refuses.
DROP INDEX "usage_settlement_attempt_idx";--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "basis" text;--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "seq" integer;--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "delta_microusd" bigint;--> statement-breakpoint
UPDATE "usage_settlement" SET "basis" = 'reported' WHERE "cost_usd" IS NOT NULL;--> statement-breakpoint
UPDATE "usage_settlement" s SET "seq" = 1, "delta_microusd" = a."cost_microusd", "basis" = a."cost_basis"
  FROM "usage_attempt" a,
       (SELECT DISTINCT ON (r."attempt_id") r."id" FROM "usage_settlement" r JOIN "usage_attempt" t ON t."id" = r."attempt_id"
         WHERE r."cost_usd" IS NOT NULL ORDER BY r."attempt_id", (r."cost_usd" = t."cost_usd") DESC, r."recorded_at", r."id") f
 WHERE s."id" = f."id" AND a."id" = s."attempt_id" AND a."state" = 'settled';--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_seq_unique" UNIQUE("attempt_id","seq");--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_basis_check" CHECK (("usage_settlement"."basis" is null) = ("usage_settlement"."cost_usd" is null) and ("usage_settlement"."basis" is null or "basis" in ('reported', 'estimated')));--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD CONSTRAINT "usage_settlement_seq_check" CHECK (("usage_settlement"."seq" is null) = ("usage_settlement"."delta_microusd" is null) and ("usage_settlement"."seq" is null or ("usage_settlement"."seq" >= 1 and "usage_settlement"."cost_usd" is not null)));