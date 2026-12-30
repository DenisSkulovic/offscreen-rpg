CREATE TABLE "collection_adoption" (
	"collection_id" uuid NOT NULL,
	"edition" integer NOT NULL,
	"adopter_id" uuid NOT NULL,
	CONSTRAINT "collection_adoption_pkey" PRIMARY KEY("collection_id","edition","adopter_id")
);
--> statement-breakpoint
ALTER TABLE "collection_adoption" ADD CONSTRAINT "collection_adoption_edition_fkey" FOREIGN KEY ("collection_id","edition") REFERENCES "public"."collection_edition"("collection_id","edition") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collection_adoption_adopter_id_idx" ON "collection_adoption" USING btree ("adopter_id");--> statement-breakpoint
-- A record is written and given back, never changed (DC-185).
REVOKE UPDATE ON TABLE "public"."collection_adoption" FROM "game_runtime";--> statement-breakpoint
-- An erasure removes the whole collection, the pins of its editions too (DC-162), and the guard of
-- 0068 lets a pin go only there (DC-184).
GRANT DELETE ON TABLE "public"."collection_indexed_edition" TO "game_runtime";--> statement-breakpoint
CREATE TRIGGER "collection_indexed_edition_guard_delete" BEFORE DELETE ON "public"."collection_indexed_edition" FOR EACH ROW EXECUTE FUNCTION "public"."collection_guard_delete"('collection_id');--> statement-breakpoint
-- Stories is the only unit that adopted before the record: each story holds what it refers to
-- (STY-80). A program of before this migration adds no record; its references still refer to the
-- edition, so nothing that they name can be erased (DC-182).
INSERT INTO "public"."collection_adoption" ("collection_id", "edition", "adopter_id")
SELECT DISTINCT "collection_id", "edition", "story_id" FROM "public"."story_configuration_reference";
