ALTER TABLE "story_configuration" ADD COLUMN "creative_settings" jsonb DEFAULT '{"invention":{"characters":"broad","groups":"broad","history":"broad","places":"broad","worldElements":"broad"},"inventionCeiling":{"characters":"broad","groups":"broad","history":"broad","places":"broad","worldElements":"broad"},"inventionPreset":"open-world","locks":[],"overrides":{}}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "settings_schema_version" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "template_key" text;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "template_version" integer;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "template_digest" text;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "prepared_key" text;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "prepared_version" integer;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD COLUMN "prepared_digest" text;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_creative_settings_check" CHECK (jsonb_typeof(creative_settings) = 'object');--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_settings_schema_version_check" CHECK (settings_schema_version = 1);--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_template_trio_check" CHECK ((template_key is null) = (template_version is null) and (template_key is null) = (template_digest is null));--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_template_key_check" CHECK (template_key ~ '^[a-z0-9-]{1,64}$');--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_template_version_check" CHECK (template_version >= 1);--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_template_digest_check" CHECK (template_digest ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_prepared_trio_check" CHECK ((prepared_key is null) = (prepared_version is null) and (prepared_key is null) = (prepared_digest is null));--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_prepared_key_check" CHECK (prepared_key ~ '^[a-z0-9-]{1,64}$');--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_prepared_version_check" CHECK (prepared_version >= 1);--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_prepared_digest_check" CHECK (prepared_digest ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_one_origin_check" CHECK (template_key is null or prepared_key is null);--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_origin_revision_check" CHECK (revision = 1 or (template_key is null and prepared_key is null));--> statement-breakpoint
ALTER TABLE "story_configuration" ALTER COLUMN "creative_settings" DROP DEFAULT;--> statement-breakpoint
ALTER TABLE "story_configuration" ALTER COLUMN "settings_schema_version" DROP DEFAULT;