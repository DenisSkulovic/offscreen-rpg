CREATE TABLE "storyteller_builtin_release" (
	"profile_id" uuid NOT NULL,
	"source_sequence" integer NOT NULL,
	"manifest_digest" text NOT NULL,
	"revision_id" uuid NOT NULL,
	"operator" text NOT NULL,
	"source_ref" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storyteller_builtin_release_pkey" PRIMARY KEY("profile_id","source_sequence"),
	CONSTRAINT "storyteller_builtin_release_source_sequence_check" CHECK ("storyteller_builtin_release"."source_sequence" between 1 and 2147483646),
	CONSTRAINT "storyteller_builtin_release_manifest_digest_check" CHECK (manifest_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "storyteller_builtin_release_operator_check" CHECK (char_length("storyteller_builtin_release"."operator") between 1 and 256),
	CONSTRAINT "storyteller_builtin_release_source_ref_check" CHECK ("storyteller_builtin_release"."source_ref" is null or char_length("storyteller_builtin_release"."source_ref") between 1 and 256)
);
--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision" ADD COLUMN "creative_defaults" jsonb;--> statement-breakpoint
ALTER TABLE "storyteller_builtin_release" ADD CONSTRAINT "storyteller_builtin_release_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."storyteller_profile"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_builtin_release" ADD CONSTRAINT "storyteller_builtin_release_profile_revision_fkey" FOREIGN KEY ("profile_id","revision_id") REFERENCES "public"."storyteller_profile_revision"("profile_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE INDEX "storyteller_builtin_release_profile_id_revision_id_idx" ON "storyteller_builtin_release" USING btree ("profile_id","revision_id");--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision" ADD CONSTRAINT "storyteller_profile_revision_creative_defaults_check" CHECK ("storyteller_profile_revision"."creative_defaults" is null or jsonb_typeof("storyteller_profile_revision"."creative_defaults") = 'object');--> statement-breakpoint
-- Append-only by least privilege (SCP E2 §3): a published built-in release is never updated or deleted
-- by the runtime role.
REVOKE UPDATE, DELETE ON TABLE "public"."storyteller_builtin_release" FROM "game_runtime";