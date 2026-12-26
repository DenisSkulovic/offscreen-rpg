ALTER TABLE "usage_lane" DROP CONSTRAINT "usage_lane_mode_check";--> statement-breakpoint
ALTER TABLE "usage_lane" ADD COLUMN "transport" text;--> statement-breakpoint
UPDATE "usage_lane" SET "transport" = 'scripted' WHERE "transport" IS NULL;--> statement-breakpoint
ALTER TABLE "usage_lane" ALTER COLUMN "transport" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "usage_lane" ADD CONSTRAINT "usage_lane_transport_check" CHECK (transport in ('scripted', 'live'));--> statement-breakpoint
ALTER TABLE "usage_lane" ADD CONSTRAINT "usage_lane_mode_check" CHECK (mode in ('disabled', 'synthetic_only', 'live_enabled'));--> statement-breakpoint
ALTER TABLE "usage_lane" ADD CONSTRAINT "usage_lane_transport_mode_check" CHECK (("usage_lane"."transport" = 'scripted' and "usage_lane"."mode" in ('disabled', 'synthetic_only'))
        or ("usage_lane"."transport" = 'live' and "usage_lane"."mode" in ('disabled', 'live_enabled')));