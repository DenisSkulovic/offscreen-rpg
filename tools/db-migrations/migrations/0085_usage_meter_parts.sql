-- A platform total may have parts (USG-327); every row that exists is part 0, and the release before
-- names the column in no statement (USG-329). It takes ACCESS EXCLUSIVE on usage_meter until commit,
-- and builds the unique index and scans for the check under it, so openings and settlements wait.
-- The table is small. It locks usage_meter alone, so it waits for the payments under way and cannot
-- deadlock with one. Run together with an earlier pending migration, whose locks are then held as
-- well, it can: one of the two is ended, and an ended migration changed nothing and is run again.
ALTER TABLE "usage_meter" ADD COLUMN "part" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_meter" ADD CONSTRAINT "usage_meter_part_unique" UNIQUE NULLS NOT DISTINCT("mode","account_id","source","provider","item","part");--> statement-breakpoint
ALTER TABLE "usage_meter" ADD CONSTRAINT "usage_meter_part_check" CHECK (
        "usage_meter"."part" BETWEEN 0 AND 15
        AND (
          "usage_meter"."account_id" IS NULL
          OR "usage_meter"."part" = 0
        )
      );