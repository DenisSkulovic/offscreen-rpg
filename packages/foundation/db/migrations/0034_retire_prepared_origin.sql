UPDATE "story_configuration" SET "creative_settings" = "creative_settings" - 'locks' WHERE "creative_settings" ? 'locks';--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_prepared_trio_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_prepared_key_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_prepared_version_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_prepared_digest_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_one_origin_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_origin_revision_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_template_trio_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_template_key_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_template_version_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP CONSTRAINT "story_configuration_template_digest_check";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "prepared_key";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "prepared_version";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "prepared_digest";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "template_key";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "template_version";--> statement-breakpoint
ALTER TABLE "story_configuration" DROP COLUMN "template_digest";