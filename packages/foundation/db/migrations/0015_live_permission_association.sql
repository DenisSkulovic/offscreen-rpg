ALTER TABLE "usage_operation" ADD COLUMN "live_permission_id" uuid;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD COLUMN "live_permission_digest" text;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD COLUMN "live_mission_key" text;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_live_permission_digest_check" CHECK ("usage_operation"."live_permission_digest" is null or "usage_operation"."live_permission_digest" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_live_mission_key_check" CHECK ("usage_operation"."live_mission_key" is null or octet_length("usage_operation"."live_mission_key") between 1 and 128);--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_live_permission_shape_check" CHECK (("usage_operation"."live_permission_id" is null and "usage_operation"."live_permission_digest" is null and "usage_operation"."live_mission_key" is null)
        or ("usage_operation"."live_permission_id" is not null and "usage_operation"."live_permission_digest" is not null and "usage_operation"."live_mission_key" is not null));--> statement-breakpoint
CREATE UNIQUE INDEX "usage_operation_live_permission_purpose_unique" ON "usage_operation" USING btree ("live_permission_id","purpose") WHERE "live_permission_id" IS NOT NULL;