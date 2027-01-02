ALTER TABLE "usage_meter" ADD COLUMN "part" smallint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_meter" ADD CONSTRAINT "usage_meter_part_unique" UNIQUE NULLS NOT DISTINCT("mode","account_id","source","provider","item","part");--> statement-breakpoint
ALTER TABLE "usage_meter" ADD CONSTRAINT "usage_meter_part_check" CHECK (
        "usage_meter"."part" BETWEEN 0 AND 15
        AND (
          "usage_meter"."account_id" IS NULL
          OR "usage_meter"."part" = 0
        )
      );