-- USG-22, USG-40, MEX-18: no call is held over money. The flags go; a settlement record is a charge or its
-- correction and needs no kind or reason. Records that moved no money stay, recognised by their absent
-- seq. A held call is an authorized one: recovery settles it from its attempt.
-- Every process that settles a call or reads Usage (Worker, API, Admin, operator commands) stops before
-- this: code from before it writes the kind and reads the flags.
DROP TABLE "usage_flag";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP CONSTRAINT "usage_settlement_kind_check";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP CONSTRAINT "usage_settlement_reason_check";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP COLUMN "kind";--> statement-breakpoint
ALTER TABLE "usage_settlement" DROP COLUMN "reason";--> statement-breakpoint
ALTER TABLE "model_call" DROP CONSTRAINT "model_call_state_check";--> statement-breakpoint
UPDATE "model_call" SET "state" = 'authorized' WHERE "state" = 'held';--> statement-breakpoint
ALTER TABLE "model_call" ADD CONSTRAINT "model_call_state_check" CHECK (state in ('recorded','reserved','authorized','accepted','settled','released'));
