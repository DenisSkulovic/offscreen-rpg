ALTER TABLE "story" ADD COLUMN "erased_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_erased_title_check" CHECK (erased_at is null or title = ' ');
--> statement-breakpoint
-- Written by hand. An erasure empties the words that a story's revisions and references hold
-- (STY-85). The runtime login may change those columns, and the guards below narrow each change to
-- that emptying, in a story marked as erased, whatever role issues the statement (STY-89).
GRANT UPDATE ("direction", "storyteller_prompt") ON TABLE "public"."story_configuration" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("alias") ON TABLE "public"."story_configuration_reference" TO "game_runtime";--> statement-breakpoint
CREATE FUNCTION "public"."story_configuration_guard_words"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.direction = '""'
		AND NEW.storyteller_prompt IS NULL
		AND EXISTS (SELECT 1 FROM "public"."story" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'story_configuration words change only as an erasure empties them';
END
$$;--> statement-breakpoint
CREATE FUNCTION "public"."story_configuration_reference_guard_name"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.alias = 'erased--' || OLD.collection_id
		AND EXISTS (SELECT 1 FROM "public"."story" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'a name of story_configuration_reference changes only as an erasure replaces it';
END
$$;--> statement-breakpoint
-- The mark is final, and nothing else of an erased story changes either.
CREATE FUNCTION "public"."story_guard_erased"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'an erased story does not change';
END
$$;--> statement-breakpoint
CREATE TRIGGER "story_configuration_guard_words" BEFORE UPDATE OF "direction", "storyteller_prompt" ON "public"."story_configuration" FOR EACH ROW WHEN ((OLD.direction, OLD.storyteller_prompt) IS DISTINCT FROM (NEW.direction, NEW.storyteller_prompt)) EXECUTE FUNCTION "public"."story_configuration_guard_words"();--> statement-breakpoint
CREATE TRIGGER "story_configuration_reference_guard_name" BEFORE UPDATE OF "alias" ON "public"."story_configuration_reference" FOR EACH ROW WHEN (OLD.alias IS DISTINCT FROM NEW.alias) EXECUTE FUNCTION "public"."story_configuration_reference_guard_name"();--> statement-breakpoint
CREATE TRIGGER "story_guard_erased" BEFORE UPDATE ON "public"."story" FOR EACH ROW WHEN (OLD.erased_at IS NOT NULL) EXECUTE FUNCTION "public"."story_guard_erased"();
