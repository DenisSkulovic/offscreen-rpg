DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "story_passage" WHERE "step_id" IS NULL OR "profile_revision" IS NULL) THEN
		RAISE EXCEPTION 'stories begun from a retired prepared experience exist; this pre-release migration needs a database without them - reset the database';
	END IF;
END $$;--> statement-breakpoint
ALTER TABLE "story_passage" DROP CONSTRAINT "story_passage_provenance_check";--> statement-breakpoint
ALTER TABLE "story_passage" DROP CONSTRAINT "story_passage_authored_step_check";--> statement-breakpoint
ALTER TABLE "story_passage" ALTER COLUMN "profile_revision" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "story_passage" ALTER COLUMN "step_id" SET NOT NULL;--> statement-breakpoint
ALTER TABLE "story_passage" DROP COLUMN "provenance";