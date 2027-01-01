-- The release before the one before names only `story_id`: what it opened while the two ran at once,
-- or after a step back, has no `subject_id` yet. It is copied once more, since no statement of this
-- release reads the old column (USG-317, USG-318). Written by hand. It locks only the
-- rows it copies, until the migration commits. Run together with 0079, whose lock on the meters is
-- then held as well, it can deadlock with a payment of such a row: one of the two is ended, and a
-- migration that was ended changed nothing and is run again.
DO $$
DECLARE
	subjects integer;
BEGIN
	SELECT count(*) INTO subjects FROM "public"."usage_operation" WHERE story_id IS NOT NULL AND subject_id IS NULL;
	-- More would hold the rows locked for long: they have to be done in bounded steps.
	IF subjects > 100000 THEN
		RAISE EXCEPTION 'subjects are to be copied in steps: % operations are left, at most 100000', subjects;
	END IF;
END
$$;--> statement-breakpoint
UPDATE "public"."usage_operation" SET subject_id = story_id WHERE story_id IS NOT NULL AND subject_id IS NULL;
