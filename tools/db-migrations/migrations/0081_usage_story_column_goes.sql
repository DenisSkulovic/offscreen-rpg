-- The old column of the subject goes (USG-317): the release before names it in no statement. Written
-- by hand: it refuses while a subject is only there, which the drop would lose (USG-325). The check
-- reads without blocking a write, and no release still running writes the column. The drop changes
-- the catalog only; it waits for the payments under way, no longer than the runner's lock wait, and
-- locks usage_operation alone. Run together with 0079 or 0080, whose locks are then held as well, it
-- can deadlock with a payment: one of the two is ended, and an ended migration changed nothing and is
-- run again.
DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "public"."usage_operation" WHERE story_id IS NOT NULL AND subject_id IS NULL) THEN
		RAISE EXCEPTION 'a subject is only in usage_operation.story_id: copy it to subject_id, then migrate again';
	END IF;
END
$$;--> statement-breakpoint
ALTER TABLE "usage_operation" DROP CONSTRAINT "usage_operation_story_check";--> statement-breakpoint
ALTER TABLE "usage_operation" DROP COLUMN "story_id";
