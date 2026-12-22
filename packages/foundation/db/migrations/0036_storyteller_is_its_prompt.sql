DO $$
BEGIN
	IF EXISTS (SELECT 1 FROM "story") THEN
		RAISE EXCEPTION 'this database holds stories; this pre-release migration needs a database without them - clear them or reset the database';
	END IF;
END $$;--> statement-breakpoint
-- Built-in Storytellers carry no skill (STL-8): their revisions lose their links, and the skill
-- versions and blobs only those links used are deleted. A skill a custom revision uses stays.
DO $$
DECLARE
	removed uuid[];
	hashes text[];
BEGIN
	removed := ARRAY(
		SELECT l."skill_version_id"
		FROM "storyteller_profile_revision_skill" l
		JOIN "storyteller_profile_revision" r ON r."id" = l."profile_revision_id"
		JOIN "storyteller_profile" p ON p."id" = r."profile_id"
		GROUP BY l."skill_version_id"
		HAVING bool_and(p."kind" = 'builtin')
	);
	hashes := ARRAY(
		SELECT DISTINCT e."value"->>'blobHash'
		FROM "skill_version" v, jsonb_each(v."tree"->'entries') e
		WHERE v."id" = ANY(removed)
	);
	DELETE FROM "storyteller_profile_revision_skill" l
	USING "storyteller_profile_revision" r, "storyteller_profile" p
	WHERE r."id" = l."profile_revision_id" AND p."id" = r."profile_id" AND p."kind" = 'builtin';
	DELETE FROM "skill_version" WHERE "id" = ANY(removed);
	DELETE FROM "skill_blob" b
	WHERE b."hash" = ANY(hashes) AND NOT EXISTS (
		SELECT 1 FROM "skill_version" v, jsonb_each(v."tree"->'entries') e
		WHERE e."value"->>'blobHash' = b."hash"
	);
END $$;--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision" DROP CONSTRAINT "storyteller_profile_revision_creative_defaults_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_creative_settings_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_settings_schema_version_check";--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision" DROP COLUMN "creative_defaults";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "creative_settings";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "settings_schema_version";--> statement-breakpoint
ALTER TABLE "story_passage" DROP COLUMN "settings";