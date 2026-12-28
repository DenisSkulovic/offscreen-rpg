-- An erasure empties the words that Story Play keeps outside the store of texts (SP-318). The runtime
-- login may change those columns, and the guards below narrow each change to that emptying, in a story
-- whose texts are erased, whatever role issues the statement (SP-345).
GRANT UPDATE ("title", "options", "at_hand") ON TABLE "public"."story_passage" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("capture") ON TABLE "public"."story_step" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("path") ON TABLE "public"."story_workspace_revision" TO "game_runtime";--> statement-breakpoint
CREATE FUNCTION "public"."story_passage_guard_words"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.title = ''
		AND NEW.options = '[]'::jsonb
		AND NEW.at_hand = '[]'::jsonb
		AND EXISTS (SELECT 1 FROM "public"."text_scope" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'story_passage words change only as an erasure empties them';
END
$$;--> statement-breakpoint
CREATE FUNCTION "public"."story_step_guard_names"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.capture = jsonb_set(OLD.capture, '{references}', (
			SELECT coalesce(jsonb_agg(jsonb_set(r.value, '{alias}', '""') ORDER BY r.n), '[]')
			FROM jsonb_array_elements(OLD.capture -> 'references') WITH ORDINALITY AS r(value, n)
		))
		AND EXISTS (SELECT 1 FROM "public"."text_scope" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'the names that story_step keeps change only as an erasure empties them';
END
$$;--> statement-breakpoint
CREATE FUNCTION "public"."story_workspace_revision_guard_path"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.path ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
		AND EXISTS (SELECT 1 FROM "public"."text_scope" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'a path of story_workspace_revision changes only as an erasure replaces it';
END
$$;--> statement-breakpoint
CREATE TRIGGER "story_passage_guard_words" BEFORE UPDATE OF "title", "options", "at_hand" ON "public"."story_passage" FOR EACH ROW WHEN ((OLD.title, OLD.options, OLD.at_hand) IS DISTINCT FROM (NEW.title, NEW.options, NEW.at_hand)) EXECUTE FUNCTION "public"."story_passage_guard_words"();--> statement-breakpoint
CREATE TRIGGER "story_step_guard_names" BEFORE UPDATE OF "capture" ON "public"."story_step" FOR EACH ROW WHEN (OLD.capture IS DISTINCT FROM NEW.capture) EXECUTE FUNCTION "public"."story_step_guard_names"();--> statement-breakpoint
CREATE TRIGGER "story_workspace_revision_guard_path" BEFORE UPDATE OF "path" ON "public"."story_workspace_revision" FOR EACH ROW WHEN (OLD.path IS DISTINCT FROM NEW.path) EXECUTE FUNCTION "public"."story_workspace_revision_guard_path"();
