CREATE TABLE "story_publication" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"sequence" integer NOT NULL,
	"admission_id" uuid NOT NULL,
	"attempt_id" uuid,
	"kind" text NOT NULL,
	"provenance" text NOT NULL,
	"passage_ordinal" integer,
	"prior_publication_id" uuid,
	"collection_edition" integer NOT NULL,
	"passage_document_id" uuid,
	"passage_version_id" uuid,
	"offered_intentions" jsonb,
	"effective_configuration_revision" integer NOT NULL,
	"prepared_release_key" text,
	"prepared_release_version" text,
	"prepared_release_digest" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_publication_story_id_sequence_key" UNIQUE("story_id","sequence"),
	CONSTRAINT "story_publication_admission_id_key" UNIQUE("admission_id"),
	CONSTRAINT "story_publication_story_id_passage_ordinal_key" UNIQUE("story_id","passage_ordinal"),
	CONSTRAINT "story_publication_story_id_sequence_kind_key" UNIQUE("story_id","sequence","kind"),
	CONSTRAINT "story_publication_kind_check" CHECK (kind in ('foundation', 'passage')),
	CONSTRAINT "story_publication_provenance_check" CHECK (provenance in ('generated', 'authored')),
	CONSTRAINT "story_publication_sequence_check" CHECK (sequence >= 1),
	CONSTRAINT "story_publication_attempt_provenance_check" CHECK ((provenance = 'generated') = (attempt_id is not null)),
	CONSTRAINT "story_publication_foundation_passage_check" CHECK ((kind = 'foundation') = (passage_ordinal is null and passage_document_id is null and passage_version_id is null and offered_intentions is null)),
	CONSTRAINT "story_publication_passage_columns_check" CHECK (kind = 'foundation' or (passage_ordinal >= 1 and passage_document_id is not null and passage_version_id is not null and offered_intentions is not null)),
	CONSTRAINT "story_publication_prepared_release_check" CHECK ((provenance = 'authored') = (prepared_release_key is not null and prepared_release_version is not null and prepared_release_digest is not null) and (provenance = 'authored' or (prepared_release_key is null and prepared_release_version is null and prepared_release_digest is null))),
	CONSTRAINT "story_publication_prior_check" CHECK ((sequence = 1) = (prior_publication_id is null)),
	CONSTRAINT "story_publication_configuration_revision_check" CHECK (effective_configuration_revision >= 1)
);
--> statement-breakpoint
CREATE TABLE "story_publication_at_hand" (
	"publication_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"scope" text NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	CONSTRAINT "story_publication_at_hand_pkey" PRIMARY KEY("publication_id","ordinal"),
	CONSTRAINT "story_publication_at_hand_ordinal_check" CHECK (ordinal >= 0 and ordinal < 20)
);
--> statement-breakpoint
CREATE TABLE "story_publication_document" (
	"publication_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"role" text NOT NULL,
	CONSTRAINT "story_publication_document_pkey" PRIMARY KEY("publication_id","document_id"),
	CONSTRAINT "story_publication_document_role_check" CHECK (role in ('passage', 'supporting'))
);
--> statement-breakpoint
CREATE TABLE "story_retained_draft" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"path" text COLLATE "C" NOT NULL,
	"content_digest" text NOT NULL,
	"created_at_sequence" integer NOT NULL,
	"released_at_sequence" integer,
	CONSTRAINT "story_retained_draft_created_check" CHECK (created_at_sequence >= 0),
	CONSTRAINT "story_retained_draft_released_check" CHECK (released_at_sequence is null or released_at_sequence >= created_at_sequence)
);
--> statement-breakpoint
ALTER TABLE "story_publication" ADD CONSTRAINT "story_publication_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_publication" ADD CONSTRAINT "story_publication_admission_slot_fkey" FOREIGN KEY ("admission_id","story_id","sequence","kind","provenance") REFERENCES "public"."story_play_admission"("id","story_id","publication_sequence","publication_kind","publication_provenance") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_publication" ADD CONSTRAINT "story_publication_attempt_fkey" FOREIGN KEY ("attempt_id","admission_id") REFERENCES "public"."story_play_attempt"("id","admission_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_publication" ADD CONSTRAINT "story_publication_prior_fkey" FOREIGN KEY ("prior_publication_id") REFERENCES "public"."story_publication"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_publication_at_hand" ADD CONSTRAINT "story_publication_at_hand_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "public"."story_publication"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_publication_document" ADD CONSTRAINT "story_publication_document_publication_id_fkey" FOREIGN KEY ("publication_id") REFERENCES "public"."story_publication"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_retained_draft" ADD CONSTRAINT "story_retained_draft_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_retained_draft" ADD CONSTRAINT "story_retained_draft_content_fkey" FOREIGN KEY ("story_id","content_digest") REFERENCES "public"."story_play_content"("story_id","digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "story_retained_draft_content_idx" ON "story_retained_draft" USING btree ("story_id","content_digest");--> statement-breakpoint
CREATE INDEX "story_retained_draft_active_idx" ON "story_retained_draft" USING btree ("story_id") WHERE released_at_sequence is null;--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_base_fkey" FOREIGN KEY ("story_id","base_sequence","base_kind") REFERENCES "public"."story_publication"("story_id","sequence","kind") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
-- Publications and their document and at-hand rows are insert-only. A retained draft is never deleted; releasing
-- it sets released_at_sequence, the only column the runtime role may update.
REVOKE UPDATE, DELETE ON TABLE "public"."story_publication", "public"."story_publication_document", "public"."story_publication_at_hand" FROM "game_runtime";--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "public"."story_retained_draft" FROM "game_runtime";--> statement-breakpoint
GRANT UPDATE ("released_at_sequence") ON TABLE "public"."story_retained_draft" TO "game_runtime";
