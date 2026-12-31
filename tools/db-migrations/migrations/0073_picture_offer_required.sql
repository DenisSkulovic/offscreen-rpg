-- Every picture has the number of an offer (IL-42). What a server of the release before 0072's wrote
-- while that migration rolled out has none: it gets the offer 1 of its passage, by the statements of
-- 0072, and the database then refuses a picture without a number. No such server may still run.
INSERT INTO "public"."story_illustration_offer" (story_id, passage_number, "number")
	SELECT DISTINCT story_id, passage_number, 1 FROM "public"."story_illustration" WHERE offer_number IS NULL
	ON CONFLICT DO NOTHING;--> statement-breakpoint
UPDATE "public"."story_illustration" SET offer_number = 1 WHERE offer_number IS NULL;--> statement-breakpoint
DROP INDEX "story_illustration_live_passage_idx";--> statement-breakpoint
DROP INDEX "story_illustration_live_offer_idx";--> statement-breakpoint
ALTER TABLE "story_illustration" ALTER COLUMN "offer_number" SET NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "story_illustration_live_offer_idx" ON "story_illustration" USING btree ("story_id","passage_number","offer_number") WHERE state <> 'failed';