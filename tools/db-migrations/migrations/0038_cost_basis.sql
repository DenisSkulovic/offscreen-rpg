ALTER TABLE "usage_attempt" DROP CONSTRAINT "usage_attempt_settled_check";--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD COLUMN "cost_basis" text;--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD COLUMN "reconcile_after" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "usage_settlement" ADD COLUMN "price_list" jsonb;--> statement-breakpoint
CREATE INDEX "usage_attempt_reconcile_idx" ON "usage_attempt" USING btree ("reconcile_after") WHERE reconcile_after is not null;--> statement-breakpoint
UPDATE "usage_attempt" SET "cost_basis" = 'reported' WHERE "state" = 'settled';--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_basis_check" CHECK ("usage_attempt"."cost_basis" is null or "cost_basis" in ('reported', 'estimated'));--> statement-breakpoint
ALTER TABLE "usage_attempt" ADD CONSTRAINT "usage_attempt_settled_check" CHECK (("usage_attempt"."state" = 'settled') = ("usage_attempt"."cost_microusd" is not null) and ("usage_attempt"."cost_usd" is null) = ("usage_attempt"."cost_microusd" is null) and ("usage_attempt"."cost_basis" is null) = ("usage_attempt"."cost_microusd" is null));