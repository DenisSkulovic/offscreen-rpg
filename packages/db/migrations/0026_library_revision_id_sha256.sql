ALTER TABLE "library_artifact_version" ALTER COLUMN "revision_id" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "library_member_version" ALTER COLUMN "revision_id" SET DATA TYPE text;--> statement-breakpoint
ALTER TABLE "library_artifact_version" ADD CONSTRAINT "library_artifact_version_revision_id_sha256" CHECK ("library_artifact_version"."revision_id" ~ '^[0-9a-f]{64}$');--> statement-breakpoint
ALTER TABLE "library_member_version" ADD CONSTRAINT "library_member_version_revision_id_sha256" CHECK ("library_member_version"."revision_id" ~ '^[0-9a-f]{64}$');