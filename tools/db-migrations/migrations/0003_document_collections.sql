-- pg_trgm is a trusted extension: the non-superuser migrator may create it with CREATE on the database.
CREATE EXTENSION IF NOT EXISTS pg_trgm;--> statement-breakpoint
CREATE TABLE "collection_document" (
	"id" uuid PRIMARY KEY NOT NULL,
	"collection_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_document_collection_id_id_key" UNIQUE("collection_id","id")
);
--> statement-breakpoint
CREATE TABLE "collection_document_version" (
	"collection_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"from_edition" integer NOT NULL,
	"to_edition" integer,
	"version_id" uuid NOT NULL,
	"path" text COLLATE "C" NOT NULL,
	"title" text NOT NULL,
	"media_type" text NOT NULL,
	"labels" text[] DEFAULT '{}'::text[] NOT NULL,
	"body_sha256" text NOT NULL,
	CONSTRAINT "collection_document_version_pkey" PRIMARY KEY("collection_id","document_id","from_edition"),
	CONSTRAINT "collection_document_version_version_id_key" UNIQUE("version_id"),
	CONSTRAINT "collection_document_version_interval_check" CHECK (from_edition >= 1 and (to_edition is null or to_edition > from_edition)),
	CONSTRAINT "collection_document_version_path_check" CHECK (octet_length(path) between 1 and 1024),
	CONSTRAINT "collection_document_version_title_check" CHECK (char_length(title) between 1 and 200),
	CONSTRAINT "collection_document_version_media_type_check" CHECK (char_length(media_type) between 1 and 255)
);
--> statement-breakpoint
CREATE TABLE "collection_edition" (
	"collection_id" uuid NOT NULL,
	"edition" integer NOT NULL,
	"title" text NOT NULL,
	"operation_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_edition_pkey" PRIMARY KEY("collection_id","edition"),
	CONSTRAINT "collection_edition_operation_key" UNIQUE("collection_id","operation_id"),
	CONSTRAINT "collection_edition_edition_check" CHECK (edition >= 0),
	CONSTRAINT "collection_edition_genesis_operation_check" CHECK ((edition = 0) = (operation_id is null)),
	CONSTRAINT "collection_edition_title_check" CHECK (char_length(title) between 1 and 200)
);
--> statement-breakpoint
CREATE TABLE "collection_grant" (
	"collection_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"role" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_grant_pkey" PRIMARY KEY("collection_id","user_id"),
	CONSTRAINT "collection_grant_role_check" CHECK (role in ('owner', 'editor', 'reader')),
	CONSTRAINT "collection_grant_user_id_check" CHECK (char_length(user_id) between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "collection_operation" (
	"collection_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"actor_user_id" text NOT NULL,
	"action" text NOT NULL,
	"digest" text NOT NULL,
	"result_kind" text NOT NULL,
	"result_edition" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "collection_operation_pkey" PRIMARY KEY("collection_id","operation_id"),
	CONSTRAINT "collection_operation_action_check" CHECK (action in ('set-grant-role', 'revoke-grant', 'edit-batch', 'publish-managed-edition')),
	CONSTRAINT "collection_operation_result_kind_check" CHECK (result_kind in ('grant-added', 'grant-role-changed', 'grant-unchanged', 'grant-revoked', 'edition-created', 'no-op')),
	CONSTRAINT "collection_operation_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "collection_operation_result_edition_check" CHECK (result_edition is null or result_edition >= 1)
);
--> statement-breakpoint
CREATE TABLE "document_body" (
	"sha256" text PRIMARY KEY NOT NULL,
	"text" text NOT NULL,
	"utf8_bytes" integer NOT NULL,
	CONSTRAINT "document_body_sha256_check" CHECK (sha256 ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "document_body_utf8_bytes_check" CHECK (utf8_bytes between 0 and 8388608 and utf8_bytes = octet_length(text))
);
--> statement-breakpoint
CREATE TABLE "document_collection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"creator_user_id" text NOT NULL,
	"creation_operation_id" uuid NOT NULL,
	"creation_digest" text NOT NULL,
	"mode" text NOT NULL,
	"manager_scope_id" text,
	"retired_at" timestamp with time zone,
	"is_public" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "document_collection_creator_operation_key" UNIQUE("creator_user_id","creation_operation_id"),
	CONSTRAINT "document_collection_mode_check" CHECK (mode in ('ordinary', 'managed')),
	CONSTRAINT "document_collection_manager_scope_check" CHECK ((mode = 'ordinary' and manager_scope_id is null) or (mode = 'managed' and manager_scope_id is not null)),
	CONSTRAINT "document_collection_managed_private_check" CHECK (mode = 'ordinary' or (not is_public and retired_at is null)),
	CONSTRAINT "document_collection_creation_digest_check" CHECK (creation_digest ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "document_search_chunk" (
	"body_sha256" text NOT NULL,
	"chunk_ordinal" integer NOT NULL,
	"start_cp" integer NOT NULL,
	"end_cp" integer NOT NULL,
	"tsv" "tsvector" NOT NULL,
	CONSTRAINT "document_search_chunk_pkey" PRIMARY KEY("body_sha256","chunk_ordinal"),
	CONSTRAINT "document_search_chunk_bounds_check" CHECK (chunk_ordinal >= 0 and start_cp >= 0 and end_cp > start_cp)
);
--> statement-breakpoint
ALTER TABLE "collection_document" ADD CONSTRAINT "collection_document_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "public"."document_collection"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_document_version" ADD CONSTRAINT "collection_document_version_document_fkey" FOREIGN KEY ("collection_id","document_id") REFERENCES "public"."collection_document"("collection_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_document_version" ADD CONSTRAINT "collection_document_version_from_edition_fkey" FOREIGN KEY ("collection_id","from_edition") REFERENCES "public"."collection_edition"("collection_id","edition") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_document_version" ADD CONSTRAINT "collection_document_version_to_edition_fkey" FOREIGN KEY ("collection_id","to_edition") REFERENCES "public"."collection_edition"("collection_id","edition") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_document_version" ADD CONSTRAINT "collection_document_version_body_sha256_fkey" FOREIGN KEY ("body_sha256") REFERENCES "public"."document_body"("sha256") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_edition" ADD CONSTRAINT "collection_edition_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "public"."document_collection"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_edition" ADD CONSTRAINT "collection_edition_operation_fkey" FOREIGN KEY ("collection_id","operation_id") REFERENCES "public"."collection_operation"("collection_id","operation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_grant" ADD CONSTRAINT "collection_grant_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "public"."document_collection"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_operation" ADD CONSTRAINT "collection_operation_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "public"."document_collection"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "document_search_chunk" ADD CONSTRAINT "document_search_chunk_body_sha256_fkey" FOREIGN KEY ("body_sha256") REFERENCES "public"."document_body"("sha256") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_document_version_open_path_key" ON "collection_document_version" USING btree ("collection_id","path") WHERE to_edition is null;--> statement-breakpoint
CREATE UNIQUE INDEX "collection_document_version_open_document_key" ON "collection_document_version" USING btree ("collection_id","document_id") WHERE to_edition is null;--> statement-breakpoint
CREATE INDEX "collection_document_version_path_idx" ON "collection_document_version" USING btree ("collection_id","path","from_edition");--> statement-breakpoint
CREATE INDEX "collection_document_version_body_sha256_idx" ON "collection_document_version" USING btree ("body_sha256");--> statement-breakpoint
CREATE INDEX "collection_grant_user_id_collection_id_idx" ON "collection_grant" USING btree ("user_id","collection_id");--> statement-breakpoint
CREATE INDEX "document_body_text_trgm_idx" ON "document_body" USING gin ("text" gin_trgm_ops);--> statement-breakpoint
CREATE INDEX "document_search_chunk_tsv_idx" ON "document_search_chunk" USING gin ("tsv");--> statement-breakpoint
-- Immutable history by least privilege (LIB E1 §3, E2 §2). The runtime role only inserts bodies, chunks,
-- editions, receipts and documents. The one lawful rewrite is closing an open interval, so
-- collection_document_version keeps UPDATE on to_edition alone and never DELETE. Roots keep UPDATE
-- (retirement and visibility are held but will write it) without DELETE; grants keep ordinary DML.
REVOKE UPDATE, DELETE ON TABLE "public"."document_body", "public"."document_search_chunk", "public"."collection_edition", "public"."collection_operation", "public"."collection_document" FROM "game_runtime";--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "public"."collection_document_version" FROM "game_runtime";--> statement-breakpoint
GRANT UPDATE ("to_edition") ON TABLE "public"."collection_document_version" TO "game_runtime";--> statement-breakpoint
REVOKE DELETE ON TABLE "public"."document_collection" FROM "game_runtime";
