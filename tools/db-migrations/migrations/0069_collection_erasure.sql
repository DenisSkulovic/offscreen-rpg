CREATE INDEX "collection_document_version_from_edition_idx" ON "collection_document_version" USING btree ("collection_id","from_edition");--> statement-breakpoint
CREATE INDEX "collection_document_version_to_edition_idx" ON "collection_document_version" USING btree ("collection_id","to_edition");--> statement-breakpoint
-- An erasure deletes a whole collection (DC-162). The runtime login may delete those rows, and the
-- guard lets one go only in a collection whose texts are erased, whatever role asks (DC-184).
GRANT DELETE ON TABLE "public"."document_collection", "public"."collection_edition", "public"."collection_document", "public"."collection_document_version", "public"."collection_operation" TO "game_runtime";--> statement-breakpoint
CREATE FUNCTION "public"."collection_guard_delete"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	-- The argument names the column that holds the id of the collection.
	IF EXISTS (SELECT 1 FROM "public"."text_scope" WHERE id = (to_jsonb(OLD) ->> TG_ARGV[0])::uuid AND erased_at IS NOT NULL) THEN
		RETURN OLD;
	END IF;
	RAISE EXCEPTION '% rows go only with an erased collection', TG_TABLE_NAME;
END
$$;--> statement-breakpoint
CREATE TRIGGER "document_collection_guard_delete" BEFORE DELETE ON "public"."document_collection" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_delete"('id');--> statement-breakpoint
CREATE TRIGGER "collection_edition_guard_delete" BEFORE DELETE ON "public"."collection_edition" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_delete"('collection_id');--> statement-breakpoint
CREATE TRIGGER "collection_document_guard_delete" BEFORE DELETE ON "public"."collection_document" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_delete"('collection_id');--> statement-breakpoint
CREATE TRIGGER "collection_document_version_guard_delete" BEFORE DELETE ON "public"."collection_document_version" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_delete"('collection_id');--> statement-breakpoint
CREATE TRIGGER "collection_operation_guard_delete" BEFORE DELETE ON "public"."collection_operation" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_delete"('collection_id');
