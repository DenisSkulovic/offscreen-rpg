CREATE TABLE "story_play_step" (
	"attempt_id" uuid NOT NULL,
	"step_id" text NOT NULL,
	"logical_attempt_id" text NOT NULL,
	"story_id" uuid NOT NULL,
	"ordinal" bigint NOT NULL,
	"turn_id" text NOT NULL,
	"parent_effect_key" text,
	"status" text NOT NULL,
	"reason" text,
	"usage_attempt_id" uuid,
	"physical_dispatch_key" text,
	"input_manifest" jsonb NOT NULL,
	"result_digest" text,
	"usage_summary" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"dispatched_at" timestamp with time zone,
	"terminal_at" timestamp with time zone,
	CONSTRAINT "story_play_step_pkey" PRIMARY KEY("attempt_id","step_id","logical_attempt_id"),
	CONSTRAINT "story_play_step_attempt_id_ordinal_key" UNIQUE("attempt_id","ordinal"),
	CONSTRAINT "story_play_step_usage_attempt_id_key" UNIQUE("usage_attempt_id"),
	CONSTRAINT "story_play_step_physical_dispatch_key_key" UNIQUE("physical_dispatch_key"),
	CONSTRAINT "story_play_step_status_check" CHECK (status in ('reserved', 'dispatched', 'answer', 'proposals', 'refused', 'failed', 'unknown', 'cancelled')),
	CONSTRAINT "story_play_step_ordinal_check" CHECK (ordinal >= 1),
	CONSTRAINT "story_play_step_unreserved_check" CHECK (usage_attempt_id is not null or (status = 'failed' and reason is not null and reason in ('content-erased', 'wire-unstable'))),
	CONSTRAINT "story_play_step_dispatch_key_check" CHECK ((physical_dispatch_key is null) = (usage_attempt_id is null)),
	CONSTRAINT "story_play_step_result_check" CHECK ((result_digest is not null) = (status in ('answer', 'proposals')))
);
--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "held_reason" text;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "failure_code" text;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "erasure_pending_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD COLUMN "deadline" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "story_play_step" ADD CONSTRAINT "story_play_step_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."story_play_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_step" ADD CONSTRAINT "story_play_step_result_content_fkey" FOREIGN KEY ("story_id","result_digest") REFERENCES "public"."story_play_content"("story_id","digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "story_play_attempt_held_idx" ON "story_play_attempt" USING btree ("id") WHERE status = 'held';--> statement-breakpoint
CREATE INDEX "story_play_attempt_erasure_pending_idx" ON "story_play_attempt" USING btree ("id") WHERE erasure_pending_at is not null;--> statement-breakpoint
REVOKE DELETE ON TABLE "public"."story_play_step" FROM "game_runtime";