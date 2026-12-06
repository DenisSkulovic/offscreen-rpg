CREATE TABLE "collection_content" (
	"collection_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"encoding" text NOT NULL,
	"base_digest" text,
	"depth" smallint NOT NULL,
	"chain_bytes" integer NOT NULL,
	"byte_length" integer NOT NULL,
	"payload" "bytea" NOT NULL,
	CONSTRAINT "collection_content_pkey" PRIMARY KEY("collection_id","digest"),
	CONSTRAINT "collection_content_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "collection_content_encoding_check" CHECK (encoding in ('raw', 'zstd', 'zstd-delta')),
	CONSTRAINT "collection_content_base_digest_check" CHECK (base_digest is null or base_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "collection_content_delta_base_check" CHECK ((encoding = 'zstd-delta') = (base_digest is not null)),
	CONSTRAINT "collection_content_root_depth_check" CHECK (base_digest is not null or depth = 0),
	CONSTRAINT "collection_content_depth_check" CHECK (depth between 0 and 32),
	CONSTRAINT "collection_content_chain_bytes_check" CHECK (chain_bytes >= 0),
	CONSTRAINT "collection_content_byte_length_check" CHECK (byte_length between 0 and 8388608)
);
--> statement-breakpoint
CREATE TABLE "collection_indexed_edition" (
	"collection_id" uuid NOT NULL,
	"edition" integer NOT NULL,
	"mode" text NOT NULL,
	CONSTRAINT "collection_indexed_edition_pkey" PRIMARY KEY("collection_id","edition"),
	CONSTRAINT "collection_indexed_edition_mode_check" CHECK (mode in ('eager', 'on-demand'))
);
--> statement-breakpoint
CREATE TABLE "collection_search_chunk" (
	"collection_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"chunk_ordinal" integer NOT NULL,
	"start_cp" integer NOT NULL,
	"end_cp" integer NOT NULL,
	"tsv" "tsvector" NOT NULL,
	CONSTRAINT "collection_search_chunk_pkey" PRIMARY KEY("collection_id","digest","chunk_ordinal"),
	CONSTRAINT "collection_search_chunk_bounds_check" CHECK (chunk_ordinal >= 0 and start_cp >= 0 and end_cp > start_cp)
);
--> statement-breakpoint
CREATE TABLE "collection_search_text" (
	"collection_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"text" text NOT NULL,
	"utf8_bytes" integer NOT NULL,
	CONSTRAINT "collection_search_text_pkey" PRIMARY KEY("collection_id","digest"),
	CONSTRAINT "collection_search_text_utf8_bytes_check" CHECK (utf8_bytes between 0 and 8388608 and utf8_bytes = octet_length(text))
);
--> statement-breakpoint
ALTER TABLE "collection_content" ALTER COLUMN "payload" SET STORAGE EXTERNAL;
--> statement-breakpoint
ALTER TABLE "collection_search_text" ALTER COLUMN "text" SET COMPRESSION lz4;
--> statement-breakpoint
ALTER TABLE "collection_document_version" DROP CONSTRAINT "collection_document_version_body_sha256_fkey";
--> statement-breakpoint
DROP INDEX "collection_document_version_body_sha256_idx";
--> statement-breakpoint
-- Backfill from the shared-body relations (STOR-INV-1 migration). Every version body becomes a raw,
-- depth-0 content row of its own collection; a body shared by two collections exists once per collection.
INSERT INTO "collection_content" ("collection_id", "digest", "encoding", "base_digest", "depth", "chain_bytes", "byte_length", "payload")
SELECT p."collection_id", p."body_sha256", 'raw', NULL, 0, 0, b."utf8_bytes", convert_to(b."text", 'UTF8')
FROM (SELECT DISTINCT "collection_id", "body_sha256" FROM "collection_document_version") p
JOIN "document_body" b ON b."sha256" = p."body_sha256";
--> statement-breakpoint
-- Carry existing story adoption pins as eager indexed editions.
INSERT INTO "collection_indexed_edition" ("collection_id", "edition", "mode")
SELECT DISTINCT "collection_id", "edition", 'eager' FROM "story_configuration_reference";
--> statement-breakpoint
-- Indexed text: the digests of open versions and of versions covering an eager indexed edition.
INSERT INTO "collection_search_text" ("collection_id", "digest", "text", "utf8_bytes")
SELECT p."collection_id", p."body_sha256", b."text", b."utf8_bytes"
FROM (
  SELECT DISTINCT v."collection_id", v."body_sha256"
  FROM "collection_document_version" v
  WHERE v."to_edition" IS NULL
     OR EXISTS (
       SELECT 1 FROM "collection_indexed_edition" e
       WHERE e."collection_id" = v."collection_id" AND e."mode" = 'eager'
         AND v."from_edition" <= e."edition" AND (v."to_edition" IS NULL OR v."to_edition" > e."edition"))
) p
JOIN "document_body" b ON b."sha256" = p."body_sha256";
--> statement-breakpoint
INSERT INTO "collection_search_chunk" ("collection_id", "digest", "chunk_ordinal", "start_cp", "end_cp", "tsv")
SELECT t."collection_id", t."digest", c."chunk_ordinal", c."start_cp", c."end_cp", c."tsv"
FROM "collection_search_text" t
JOIN "document_search_chunk" c ON c."body_sha256" = t."digest";
--> statement-breakpoint
ALTER TABLE "collection_content" ADD CONSTRAINT "collection_content_collection_id_fkey" FOREIGN KEY ("collection_id") REFERENCES "public"."document_collection"("id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "collection_content" ADD CONSTRAINT "collection_content_base_fkey" FOREIGN KEY ("collection_id","base_digest") REFERENCES "public"."collection_content"("collection_id","digest") ON DELETE no action ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "collection_indexed_edition" ADD CONSTRAINT "collection_indexed_edition_edition_fkey" FOREIGN KEY ("collection_id","edition") REFERENCES "public"."collection_edition"("collection_id","edition") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "collection_search_chunk" ADD CONSTRAINT "collection_search_chunk_text_fkey" FOREIGN KEY ("collection_id","digest") REFERENCES "public"."collection_search_text"("collection_id","digest") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "collection_search_text" ADD CONSTRAINT "collection_search_text_content_fkey" FOREIGN KEY ("collection_id","digest") REFERENCES "public"."collection_content"("collection_id","digest") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "collection_content_base_idx" ON "collection_content" USING btree ("collection_id","base_digest") WHERE base_digest is not null;
--> statement-breakpoint
CREATE INDEX "collection_search_chunk_tsv_idx" ON "collection_search_chunk" USING gin ("tsv");
--> statement-breakpoint
CREATE INDEX "collection_search_text_trgm_idx" ON "collection_search_text" USING gin ("text" gin_trgm_ops);
--> statement-breakpoint
ALTER TABLE "collection_document_version" ADD CONSTRAINT "collection_document_version_body_sha256_fkey" FOREIGN KEY ("collection_id","body_sha256") REFERENCES "public"."collection_content"("collection_id","digest") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
CREATE INDEX "collection_document_version_body_sha256_idx" ON "collection_document_version" USING btree ("collection_id","body_sha256");
--> statement-breakpoint
ALTER TABLE "document_body" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
ALTER TABLE "document_search_chunk" DISABLE ROW LEVEL SECURITY;
--> statement-breakpoint
DROP TABLE "document_body" CASCADE;
--> statement-breakpoint
DROP TABLE "document_search_chunk" CASCADE;
--> statement-breakpoint
-- Immutable history by least privilege. Content and indexed-edition rows are insert-only for the runtime
-- role; indexed text and its chunks are derived rows the runtime role inserts and deletes but never updates.
REVOKE UPDATE, DELETE ON TABLE "public"."collection_content", "public"."collection_indexed_edition" FROM "game_runtime";
REVOKE UPDATE ON TABLE "public"."collection_search_text", "public"."collection_search_chunk" FROM "game_runtime";
