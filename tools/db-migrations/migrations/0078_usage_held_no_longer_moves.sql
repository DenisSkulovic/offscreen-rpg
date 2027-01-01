-- The next release names `held_microusd` in no statement (USG-300): it inserts without it, and the
-- release before, which still moves it, may take it below zero. The index of open operations goes: no
-- query asks for open operations without also accepting closed ones with a call in flight.
-- It is dropped first: a change of money locks usage_operation before a meter, and so must this.
DROP INDEX "usage_operation_open_idx";--> statement-breakpoint
ALTER TABLE "usage_meter" DROP CONSTRAINT "usage_meter_amounts_check";--> statement-breakpoint
ALTER TABLE "usage_meter" ALTER COLUMN "held_microusd" SET DEFAULT 0;--> statement-breakpoint
ALTER TABLE "usage_meter" ADD CONSTRAINT "usage_meter_amounts_check" CHECK ("usage_meter"."settled_microusd" >= 0);