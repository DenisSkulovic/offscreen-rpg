CREATE TABLE "skill_blob" (
	"hash" text PRIMARY KEY NOT NULL,
	"content" text NOT NULL,
	"size" integer NOT NULL,
	"mime_type" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_blob_hash_check" CHECK (hash ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "skill_blob_size_check" CHECK ("skill_blob"."size" >= 0)
);
--> statement-breakpoint
CREATE TABLE "skill_version" (
	"id" uuid PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"version" integer NOT NULL,
	"digest" text NOT NULL,
	"tree" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "skill_version_digest_key" UNIQUE("digest"),
	CONSTRAINT "skill_version_name_version_key" UNIQUE("name","version"),
	CONSTRAINT "skill_version_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "skill_version_version_check" CHECK ("skill_version"."version" > 0),
	CONSTRAINT "skill_version_name_check" CHECK (char_length("skill_version"."name") between 1 and 64)
);
--> statement-breakpoint
CREATE TABLE "storyteller_profile" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"builtin_key" text,
	"is_public" boolean DEFAULT false NOT NULL,
	"is_archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storyteller_profile_builtin_key_key" UNIQUE("builtin_key"),
	CONSTRAINT "storyteller_profile_kind_check" CHECK ("storyteller_profile"."kind" in ('custom', 'builtin')),
	CONSTRAINT "storyteller_profile_builtin_key_check" CHECK (("storyteller_profile"."kind" = 'builtin') = ("storyteller_profile"."builtin_key" is not null))
);
--> statement-breakpoint
CREATE TABLE "storyteller_profile_member" (
	"profile_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storyteller_profile_member_pkey" PRIMARY KEY("profile_id","user_id"),
	CONSTRAINT "storyteller_profile_member_role_check" CHECK ("storyteller_profile_member"."role" in ('OWNER', 'EDITOR', 'READER')),
	CONSTRAINT "storyteller_profile_member_user_id_check" CHECK (char_length("storyteller_profile_member"."user_id") between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "storyteller_profile_receipt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"actor_id" text NOT NULL,
	"profile_id" uuid,
	"action" text NOT NULL,
	"request_key" text NOT NULL,
	"request_digest" text NOT NULL,
	"result_profile_id" uuid NOT NULL,
	"result_revision_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storyteller_profile_receipt_request_digest_check" CHECK (request_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "storyteller_profile_receipt_request_key_check" CHECK (char_length("storyteller_profile_receipt"."request_key") between 1 and 128),
	CONSTRAINT "storyteller_profile_receipt_actor_id_check" CHECK (char_length("storyteller_profile_receipt"."actor_id") between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "storyteller_profile_revision" (
	"id" uuid PRIMARY KEY NOT NULL,
	"profile_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"name" text NOT NULL,
	"description" text NOT NULL,
	"body" text NOT NULL,
	"body_sha256" text NOT NULL,
	"presentation" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_by" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "storyteller_profile_revision_profile_id_revision_key" UNIQUE("profile_id","revision"),
	CONSTRAINT "storyteller_profile_revision_revision_check" CHECK ("storyteller_profile_revision"."revision" > 0),
	CONSTRAINT "storyteller_profile_revision_body_sha256_check" CHECK (body_sha256 ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "storyteller_profile_revision_name_check" CHECK (char_length("storyteller_profile_revision"."name") between 1 and 120 and btrim("storyteller_profile_revision"."name") <> ''),
	CONSTRAINT "storyteller_profile_revision_description_check" CHECK (char_length("storyteller_profile_revision"."description") <= 512),
	CONSTRAINT "storyteller_profile_revision_body_check" CHECK (octet_length("storyteller_profile_revision"."body") between 1 and 8192 and btrim("storyteller_profile_revision"."body") <> ''),
	CONSTRAINT "storyteller_profile_revision_created_by_check" CHECK (char_length("storyteller_profile_revision"."created_by") between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "storyteller_profile_revision_skill" (
	"profile_revision_id" uuid NOT NULL,
	"skill_version_id" uuid NOT NULL,
	CONSTRAINT "storyteller_profile_revision_skill_pkey" PRIMARY KEY("profile_revision_id","skill_version_id")
);
--> statement-breakpoint
ALTER TABLE "storyteller_profile_member" ADD CONSTRAINT "storyteller_profile_member_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."storyteller_profile"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_profile_receipt" ADD CONSTRAINT "storyteller_profile_receipt_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."storyteller_profile"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_profile_receipt" ADD CONSTRAINT "storyteller_profile_receipt_result_profile_id_fkey" FOREIGN KEY ("result_profile_id") REFERENCES "public"."storyteller_profile"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_profile_receipt" ADD CONSTRAINT "storyteller_profile_receipt_result_revision_id_fkey" FOREIGN KEY ("result_revision_id") REFERENCES "public"."storyteller_profile_revision"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision" ADD CONSTRAINT "storyteller_profile_revision_profile_id_fkey" FOREIGN KEY ("profile_id") REFERENCES "public"."storyteller_profile"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision_skill" ADD CONSTRAINT "storyteller_profile_revision_skill_profile_revision_id_fkey" FOREIGN KEY ("profile_revision_id") REFERENCES "public"."storyteller_profile_revision"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision_skill" ADD CONSTRAINT "storyteller_profile_revision_skill_skill_version_id_fkey" FOREIGN KEY ("skill_version_id") REFERENCES "public"."skill_version"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE INDEX "storyteller_profile_member_user_id_idx" ON "storyteller_profile_member" USING btree ("user_id");--> statement-breakpoint
CREATE UNIQUE INDEX "storyteller_profile_receipt_unscoped_key" ON "storyteller_profile_receipt" USING btree ("actor_id","action","request_key") WHERE "storyteller_profile_receipt"."profile_id" is null;--> statement-breakpoint
CREATE UNIQUE INDEX "storyteller_profile_receipt_scoped_key" ON "storyteller_profile_receipt" USING btree ("actor_id","profile_id","action","request_key") WHERE "storyteller_profile_receipt"."profile_id" is not null;--> statement-breakpoint
CREATE INDEX "storyteller_profile_revision_skill_skill_version_id_idx" ON "storyteller_profile_revision_skill" USING btree ("skill_version_id");--> statement-breakpoint
-- Append-only by least privilege (STO E1 §3): revisions, their skill rows, receipts and published skills
-- are never updated or deleted by the runtime role. Roots and members keep ordinary runtime DML.
REVOKE UPDATE, DELETE ON TABLE "public"."storyteller_profile_revision", "public"."storyteller_profile_revision_skill", "public"."storyteller_profile_receipt", "public"."skill_version", "public"."skill_blob" FROM "game_runtime";
