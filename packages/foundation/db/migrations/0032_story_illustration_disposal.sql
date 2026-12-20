CREATE TABLE "story_illustration_disposal" (
	"id" uuid PRIMARY KEY NOT NULL,
	"request_id" text NOT NULL,
	"mode" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempted_at" timestamp with time zone,
	CONSTRAINT "story_illustration_disposal_mode_check" CHECK (mode in ('live', 'scripted'))
);
--> statement-breakpoint
CREATE INDEX "story_illustration_disposal_order_idx" ON "story_illustration_disposal" USING btree (coalesce("attempted_at", "created_at"),"id");