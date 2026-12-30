ALTER TABLE "collection_edition" DROP CONSTRAINT "collection_edition_genesis_operation_check";--> statement-breakpoint
ALTER TABLE "document_collection" DROP CONSTRAINT "document_collection_mode_check";--> statement-breakpoint
ALTER TABLE "document_collection" DROP CONSTRAINT "document_collection_manager_scope_check";--> statement-breakpoint
ALTER TABLE "document_collection" ALTER COLUMN "creator_user_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "document_collection" ALTER COLUMN "creation_operation_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "document_collection" ALTER COLUMN "creation_digest" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "collection_edition" ADD CONSTRAINT "collection_edition_genesis_operation_check" CHECK (edition > 0 or operation_id is null);--> statement-breakpoint
ALTER TABLE "document_collection" ADD CONSTRAINT "document_collection_creation_check" CHECK (num_nulls(creator_user_id, creation_operation_id, creation_digest) = case when mode = 'erased' then 3 else 0 end);--> statement-breakpoint
ALTER TABLE "document_collection" ADD CONSTRAINT "document_collection_mode_check" CHECK (mode in ('ordinary', 'managed', 'erased'));--> statement-breakpoint
ALTER TABLE "document_collection" ADD CONSTRAINT "document_collection_manager_scope_check" CHECK ((mode = 'managed') = (manager_scope_id is not null));--> statement-breakpoint
-- An erasure marks the collection first, and what goes and what changes goes by that mark, whatever
-- role asks (DC-184). This replaces the guard of 0069, which asked for erased texts. A program of
-- before this migration sets no mark, so its erasure of a whole collection fails at the new guard
-- and changes nothing; nothing calls it yet. An erasure takes away the link of a kept edition to the
-- record of its operation.
GRANT UPDATE ("operation_id") ON TABLE "public"."collection_edition" TO "game_runtime";--> statement-breakpoint
CREATE FUNCTION "public"."collection_guard_erasure"() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE
	-- The first argument names the column that holds the id of the collection; the second, where
	-- there is one, the column that holds the edition at which the row begins.
	held jsonb := to_jsonb(OLD);
	root uuid := (held ->> TG_ARGV[0])::uuid;
BEGIN
	IF NOT EXISTS (SELECT 1 FROM "public"."document_collection" WHERE id = root AND mode = 'erased') THEN
		RAISE EXCEPTION '% rows go only with an erased collection', TG_TABLE_NAME;
	END IF;
	IF TG_OP = 'UPDATE' THEN
		RETURN NEW;
	END IF;
	-- What begins up to the newest adopted edition is what an adopter reads. Without an adoption
	-- the comparison is with null and refuses nothing.
	IF TG_NARGS > 1 AND (held ->> TG_ARGV[1])::integer <= (SELECT max(edition) FROM "public"."collection_adoption" WHERE collection_id = root) THEN
		RAISE EXCEPTION '% rows that an adopter reads do not go', TG_TABLE_NAME;
	END IF;
	RETURN OLD;
END
$$;--> statement-breakpoint
DROP TRIGGER "document_collection_guard_delete" ON "public"."document_collection";--> statement-breakpoint
DROP TRIGGER "collection_edition_guard_delete" ON "public"."collection_edition";--> statement-breakpoint
DROP TRIGGER "collection_document_guard_delete" ON "public"."collection_document";--> statement-breakpoint
DROP TRIGGER "collection_document_version_guard_delete" ON "public"."collection_document_version";--> statement-breakpoint
DROP TRIGGER "collection_operation_guard_delete" ON "public"."collection_operation";--> statement-breakpoint
DROP TRIGGER "collection_indexed_edition_guard_delete" ON "public"."collection_indexed_edition";--> statement-breakpoint
DROP FUNCTION "public"."collection_guard_delete"();--> statement-breakpoint
CREATE TRIGGER "document_collection_guard_erasure" BEFORE DELETE ON "public"."document_collection" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('id');--> statement-breakpoint
CREATE TRIGGER "collection_edition_guard_erasure" BEFORE DELETE ON "public"."collection_edition" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('collection_id', 'edition');--> statement-breakpoint
CREATE TRIGGER "collection_edition_guard_unlink" BEFORE UPDATE OF "operation_id" ON "public"."collection_edition" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('collection_id');--> statement-breakpoint
CREATE TRIGGER "collection_document_guard_erasure" BEFORE DELETE ON "public"."collection_document" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('collection_id');--> statement-breakpoint
CREATE TRIGGER "collection_document_version_guard_erasure" BEFORE DELETE ON "public"."collection_document_version" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('collection_id', 'from_edition');--> statement-breakpoint
CREATE TRIGGER "collection_operation_guard_erasure" BEFORE DELETE ON "public"."collection_operation" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('collection_id');--> statement-breakpoint
CREATE TRIGGER "collection_indexed_edition_guard_erasure" BEFORE DELETE ON "public"."collection_indexed_edition" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_erasure"('collection_id', 'edition');--> statement-breakpoint
-- The mark is final, and nothing else of an erased root changes (DC-184).
CREATE FUNCTION "public"."collection_guard_erased_root"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	RAISE EXCEPTION 'an erased collection does not change';
END
$$;--> statement-breakpoint
CREATE TRIGGER "document_collection_guard_erased_root" BEFORE UPDATE ON "public"."document_collection" FOR EACH ROW WHEN (OLD.mode = 'erased') EXECUTE FUNCTION "public"."collection_guard_erased_root"();
