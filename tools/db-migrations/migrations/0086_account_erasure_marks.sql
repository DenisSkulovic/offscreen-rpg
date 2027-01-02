ALTER TABLE "account_closure" ADD COLUMN "erasure_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "account_closure" ADD COLUMN "erasure_tried_at" timestamp with time zone;