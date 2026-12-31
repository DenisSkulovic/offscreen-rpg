ALTER TABLE "usage_operation" ADD COLUMN "subject_id" text;--> statement-breakpoint
ALTER TABLE "usage_operation" ADD CONSTRAINT "usage_operation_subject_check" CHECK ("usage_operation"."subject_id" is null or octet_length("subject_id") between 1 and 256);--> statement-breakpoint
-- Each operation that has a subject gets it in the column of its own (USG-318). Written by hand. A
-- server of the release before writes only `story_id` while this one rolls out; the program reads
-- either (USG-317), and the migration of the release after this one repeats the copy.
DO $$
DECLARE
	subjects integer;
BEGIN
	SELECT count(*) INTO subjects FROM "public"."usage_operation" WHERE story_id IS NOT NULL;
	-- More would hold the rows locked for long: they have to be done in bounded steps.
	IF subjects > 100000 THEN
		RAISE EXCEPTION 'subjects are to be copied in steps: % operations have one, at most 100000', subjects;
	END IF;
END
$$;--> statement-breakpoint
UPDATE "public"."usage_operation" SET subject_id = story_id WHERE story_id IS NOT NULL;
