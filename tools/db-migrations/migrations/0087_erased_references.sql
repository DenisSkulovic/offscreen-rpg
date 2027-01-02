-- Written by hand. An erasure removes a story's references and gives its adoptions back (STY-97),
-- so that a collection the story took in can be erased completely. Reference names no longer change.
-- Locks: the grant and the revoke lock no rows; CREATE TRIGGER takes SHARE ROW EXCLUSIVE on
-- story_configuration_reference for an instant, so a story creation or a save waits for it and no
-- read does. No row is rewritten.
-- Not compatible with the program before it: its erasure of a story renames the references, and
-- that now fails with a refused permission. Nobody can ask for an erasure in that program, and for
-- the same reason no story of it needs a repair.
REVOKE UPDATE ("alias") ON TABLE "public"."story_configuration_reference" FROM "game_runtime";--> statement-breakpoint
GRANT DELETE ON TABLE "public"."story_configuration_reference" TO "game_runtime";--> statement-breakpoint
CREATE OR REPLACE FUNCTION "public"."story_configuration_reference_guard_name"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'a name of story_configuration_reference does not change';
END
$$;--> statement-breakpoint
CREATE FUNCTION "public"."story_configuration_reference_guard_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF EXISTS (SELECT 1 FROM "public"."story" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION 'a story_configuration_reference goes only when its story is erased';
END
$$;--> statement-breakpoint
CREATE TRIGGER "story_configuration_reference_guard_delete" BEFORE DELETE ON "public"."story_configuration_reference" FOR EACH ROW EXECUTE FUNCTION "public"."story_configuration_reference_guard_delete"();
