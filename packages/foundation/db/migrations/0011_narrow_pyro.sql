ALTER TABLE "story_play_admission" ADD COLUMN "composition_digest" text;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "usage_operation_id" uuid;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "start_state" text DEFAULT 'pending' NOT NULL;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "start_requested_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
CREATE INDEX "story_play_attempt_pending_start_idx" ON "story_play_attempt" USING btree ("start_state","start_requested_at") WHERE start_state = 'pending';--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD CONSTRAINT "story_play_attempt_usage_operation_id_key" UNIQUE("usage_operation_id");--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_composition_digest_check" CHECK (composition_digest is null or composition_digest ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_prepared_composition_check" CHECK (purpose <> 'prepared-opening' or composition_digest is null);--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD CONSTRAINT "story_play_attempt_start_state_check" CHECK (start_state in ('pending', 'started'));