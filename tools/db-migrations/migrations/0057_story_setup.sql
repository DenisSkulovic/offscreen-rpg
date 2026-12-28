CREATE TABLE "story_setup" (
	"story_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"library_edition" integer NOT NULL,
	"at_hand" jsonb NOT NULL,
	"kept_for_revision" integer,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_setup_pkey" PRIMARY KEY("story_id","number"),
	CONSTRAINT "story_setup_at_hand_check" CHECK (jsonb_typeof(at_hand) = 'array' and jsonb_array_length(at_hand) <= 20)
);
--> statement-breakpoint
ALTER TABLE "story_step" DROP CONSTRAINT "story_step_story_id_base_key";--> statement-breakpoint
ALTER TABLE "story_step" DROP CONSTRAINT "story_step_opening_base_check";--> statement-breakpoint
ALTER TABLE "story_step" DROP CONSTRAINT "story_step_kind_check";--> statement-breakpoint
ALTER TABLE "story_step" ADD COLUMN "setup_number" integer;--> statement-breakpoint
-- Moved by hand above the foreign key that needs it.
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_story_id_setup_number_key" UNIQUE("story_id","setup_number");--> statement-breakpoint
ALTER TABLE "story_setup" ADD CONSTRAINT "story_setup_step_fkey" FOREIGN KEY ("story_id","number") REFERENCES "public"."story_step"("story_id","setup_number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_setup" ADD CONSTRAINT "story_setup_kept_for_revision_fkey" FOREIGN KEY ("story_id","kept_for_revision") REFERENCES "public"."story_configuration"("story_id","revision") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "story_step_story_id_base_key" ON "story_step" USING btree ("story_id","base") WHERE kind <> 'setup';--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_kind_base_check" CHECK ((kind = 'continuation') = (base > 0));--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_setup_number_check" CHECK ((kind = 'setup') = (setup_number is not null) and setup_number >= 1);--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_setup_passage_check" CHECK (kind <> 'setup' or published_passage is null);--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_kind_check" CHECK (kind in ('setup', 'opening', 'continuation'));--> statement-breakpoint
-- Written by hand. A setup is written once, and only an erasure empties its documents at hand
-- (SP-345, SP-377).
REVOKE UPDATE, DELETE ON TABLE "public"."story_setup" FROM "game_runtime";--> statement-breakpoint
GRANT UPDATE ("at_hand") ON TABLE "public"."story_setup" TO "game_runtime";--> statement-breakpoint
CREATE FUNCTION "public"."story_setup_guard_words"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
	IF NEW.at_hand = '[]'::jsonb
		AND EXISTS (SELECT 1 FROM "public"."text_scope" WHERE id = OLD.story_id AND erased_at IS NOT NULL) THEN
		RETURN NEW;
	END IF;
	RAISE EXCEPTION 'story_setup words change only as an erasure empties them';
END
$$;--> statement-breakpoint
CREATE TRIGGER "story_setup_guard_words" BEFORE UPDATE OF "at_hand" ON "public"."story_setup" FOR EACH ROW WHEN (OLD.at_hand IS DISTINCT FROM NEW.at_hand) EXECUTE FUNCTION "public"."story_setup_guard_words"();
