-- IL-26, IL-44 to IL-46: what a passage offers to have drawn, and the number of the offer on an
-- illustration of one. Every record stays as it was, without a number, and code from before goes on
-- writing records without one.
CREATE TABLE "story_illustration_offer" (
	"story_id" uuid NOT NULL,
	"passage_number" integer NOT NULL,
	"number" integer NOT NULL,
	"place" integer,
	"shape" text,
	"title" text,
	"description" text,
	"prompt" text,
	CONSTRAINT "story_illustration_offer_pkey" PRIMARY KEY("story_id","passage_number","number"),
	CONSTRAINT "story_illustration_offer_passage_number_check" CHECK (passage_number >= 1),
	CONSTRAINT "story_illustration_offer_number_check" CHECK (number >= 1 and number <= 8),
	CONSTRAINT "story_illustration_offer_shape_check" CHECK (shape in ('landscape', 'portrait', 'square'))
);
--> statement-breakpoint
-- First, because it locks `story`: an erasure too takes the story before its illustrations.
ALTER TABLE "story_illustration_offer" ADD CONSTRAINT "story_illustration_offer_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
DROP INDEX "story_illustration_live_passage_idx";--> statement-breakpoint
ALTER TABLE "story_illustration" ADD COLUMN "offer_number" integer;--> statement-breakpoint
ALTER TABLE "story_illustration" ADD CONSTRAINT "story_illustration_offer_fkey" FOREIGN KEY ("story_id","passage_number","offer_number") REFERENCES "public"."story_illustration_offer"("story_id","passage_number","number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "story_illustration_story_passage_offer_created_at_idx" ON "story_illustration" USING btree ("story_id","passage_number","offer_number","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "story_illustration_live_offer_idx" ON "story_illustration" USING btree ("story_id","passage_number","offer_number") WHERE state <> 'failed' and offer_number is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "story_illustration_live_passage_idx" ON "story_illustration" USING btree ("story_id","passage_number") WHERE state <> 'failed' and offer_number is null;--> statement-breakpoint
-- Written by hand: an offer is written once and never changed (IL-26).
REVOKE UPDATE ON TABLE "public"."story_illustration_offer" FROM "game_runtime";
