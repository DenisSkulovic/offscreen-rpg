CREATE INDEX "storyteller_profile_receipt_profile_id_idx" ON "storyteller_profile_receipt" USING btree ("profile_id");--> statement-breakpoint
CREATE INDEX "storyteller_profile_receipt_result_profile_id_idx" ON "storyteller_profile_receipt" USING btree ("result_profile_id");--> statement-breakpoint
CREATE INDEX "storyteller_profile_receipt_result_revision_id_idx" ON "storyteller_profile_receipt" USING btree ("result_revision_id");--> statement-breakpoint
-- An erasure of an account deletes versions of a profile and the records that name them. The
-- runtime login may delete those rows, and the guard lets one go only when its profile is custom
-- and has no member, whatever role asks (STL-106). No role gets to change one.
GRANT DELETE ON TABLE "public"."storyteller_profile_revision", "public"."storyteller_profile_revision_skill", "public"."storyteller_profile_receipt" TO "game_runtime";--> statement-breakpoint
CREATE FUNCTION "public"."storyteller_guard_erasure"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	-- The argument names the column that holds the id of the profile. A skill of a revision holds
	-- none and names its profile through the revision.
	held jsonb := to_jsonb(OLD);
	root uuid;
BEGIN
	IF TG_NARGS > 0 THEN
		root := (held ->> TG_ARGV[0])::uuid;
	ELSE
		SELECT profile_id INTO root FROM "public"."storyteller_profile_revision" WHERE id = (held ->> 'profile_revision_id')::uuid;
	END IF;
	IF NOT EXISTS (
		SELECT
		FROM "public"."storyteller_profile" AS profile
		WHERE profile.id = root
			AND profile.kind = 'custom'
			AND NOT EXISTS (SELECT FROM "public"."storyteller_profile_member" AS member WHERE member.profile_id = profile.id)
	) THEN
		RAISE EXCEPTION '% rows go only with a custom profile without a member', TG_TABLE_NAME;
	END IF;
	RETURN OLD;
END
$$;--> statement-breakpoint
CREATE TRIGGER "storyteller_profile_revision_guard_erasure" BEFORE DELETE ON "public"."storyteller_profile_revision" FOR EACH ROW EXECUTE FUNCTION "public"."storyteller_guard_erasure"('profile_id');--> statement-breakpoint
CREATE TRIGGER "storyteller_profile_revision_skill_guard_erasure" BEFORE DELETE ON "public"."storyteller_profile_revision_skill" FOR EACH ROW EXECUTE FUNCTION "public"."storyteller_guard_erasure"();--> statement-breakpoint
CREATE TRIGGER "storyteller_profile_receipt_guard_erasure" BEFORE DELETE ON "public"."storyteller_profile_receipt" FOR EACH ROW EXECUTE FUNCTION "public"."storyteller_guard_erasure"('result_profile_id');
