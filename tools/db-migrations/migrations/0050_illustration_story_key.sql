-- SP-219: an illustration's record is keyed to its story and no longer to a passage, so that the record can
-- move to a package that knows no passage. Every row stays: the key dropped here held each to a story and a
-- passage number from 1. Code before and after works with either key, so no process has to stop.
ALTER TABLE "story_illustration" DROP CONSTRAINT "story_illustration_story_id_passage_number_fkey";
--> statement-breakpoint
ALTER TABLE "story_illustration" ADD CONSTRAINT "story_illustration_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_illustration" ADD CONSTRAINT "story_illustration_passage_number_check" CHECK (passage_number >= 1);