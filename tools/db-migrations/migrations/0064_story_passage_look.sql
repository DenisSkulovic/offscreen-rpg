ALTER TABLE "story_passage" ADD COLUMN "scene" jsonb;--> statement-breakpoint
-- Written by hand: the look of a passage is emptied with its words and changes in no other way
-- (SP-399, SP-345). The erasure of the release before runs beside this one and does not name the
-- column, so the guard empties it in every change that it lets through.
GRANT UPDATE ("scene") ON TABLE "public"."story_passage" TO "game_runtime";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."story_passage_guard_words"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.title = ''
		AND NEW.options = '[]'::jsonb
		AND NEW.at_hand = '[]'::jsonb
		AND (NEW.scene IS NULL OR NEW.scene IS NOT DISTINCT FROM OLD.scene)
		AND EXISTS (SELECT 1 FROM "public"."text_scope" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		NEW.scene := NULL;
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'story_passage words change only as an erasure empties them';
END
$$;--> statement-breakpoint
CREATE OR REPLACE TRIGGER "story_passage_guard_words" BEFORE UPDATE OF "title", "options", "at_hand", "scene" ON "public"."story_passage" FOR EACH ROW WHEN ((OLD.title, OLD.options, OLD.at_hand, OLD.scene) IS DISTINCT FROM (NEW.title, NEW.options, NEW.at_hand, NEW.scene)) EXECUTE FUNCTION "public"."story_passage_guard_words"();
