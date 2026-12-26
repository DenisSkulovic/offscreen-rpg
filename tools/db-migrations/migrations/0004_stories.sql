CREATE TABLE "story" (
	"id" uuid PRIMARY KEY NOT NULL,
	"title" text NOT NULL,
	"lifecycle" text NOT NULL,
	"managed_collection_id" uuid NOT NULL,
	"current_configuration_revision" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_managed_collection_id_key" UNIQUE("managed_collection_id"),
	CONSTRAINT "story_lifecycle_check" CHECK (lifecycle in ('active', 'archived', 'finished')),
	CONSTRAINT "story_title_check" CHECK (char_length(title) between 1 and 200),
	CONSTRAINT "story_current_configuration_revision_check" CHECK (current_configuration_revision >= 1)
);
--> statement-breakpoint
CREATE TABLE "story_configuration" (
	"story_id" uuid NOT NULL,
	"revision" integer NOT NULL,
	"profile_id" uuid NOT NULL,
	"profile_revision_id" uuid NOT NULL,
	"direction" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_configuration_pkey" PRIMARY KEY("story_id","revision"),
	CONSTRAINT "story_configuration_revision_check" CHECK (revision >= 1),
	CONSTRAINT "story_configuration_direction_check" CHECK (char_length(direction) between 2 and 144002 and left(direction, 1) = '"' and right(direction, 1) = '"')
);
--> statement-breakpoint
CREATE TABLE "story_configuration_reference" (
	"story_id" uuid NOT NULL,
	"configuration_revision" integer NOT NULL,
	"collection_id" uuid NOT NULL,
	"edition" integer NOT NULL,
	"alias" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_configuration_reference_pkey" PRIMARY KEY("story_id","configuration_revision","collection_id"),
	CONSTRAINT "story_configuration_reference_alias_key" UNIQUE("story_id","configuration_revision","alias"),
	CONSTRAINT "story_configuration_reference_alias_check" CHECK (alias ~ '^[a-z0-9-]{1,48}$'),
	CONSTRAINT "story_configuration_reference_edition_check" CHECK (edition >= 0)
);
--> statement-breakpoint
CREATE TABLE "story_member" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"user_id" text NOT NULL,
	"can_admin" boolean NOT NULL,
	"can_read" boolean NOT NULL,
	"can_play" boolean NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_member_story_id_user_id_key" UNIQUE("story_id","user_id"),
	CONSTRAINT "story_member_user_id_check" CHECK (char_length(user_id) between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "story_receipt" (
	"actor_user_id" text NOT NULL,
	"key" text NOT NULL,
	"action" text NOT NULL,
	"intent" text NOT NULL,
	"digest" text NOT NULL,
	"story_id" uuid,
	"result_configuration_revision" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_receipt_pkey" PRIMARY KEY("actor_user_id","action","key"),
	CONSTRAINT "story_receipt_action_check" CHECK (action in ('create-story', 'save-configuration')),
	CONSTRAINT "story_receipt_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_receipt_intent_check" CHECK (char_length(intent) >= 1),
	CONSTRAINT "story_receipt_actor_user_id_check" CHECK (char_length(actor_user_id) between 1 and 256),
	CONSTRAINT "story_receipt_key_check" CHECK (char_length(key) between 1 and 128),
	CONSTRAINT "story_receipt_result_check" CHECK ((action = 'create-story' or story_id is not null) and (result_configuration_revision is null or result_configuration_revision >= 1))
);
--> statement-breakpoint
ALTER TABLE "storyteller_profile_revision" ADD CONSTRAINT "storyteller_profile_revision_profile_id_id_key" UNIQUE("profile_id","id");--> statement-breakpoint
ALTER TABLE "story" ADD CONSTRAINT "story_managed_collection_id_fkey" FOREIGN KEY ("managed_collection_id") REFERENCES "public"."document_collection"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "story_configuration" ADD CONSTRAINT "story_configuration_profile_revision_fkey" FOREIGN KEY ("profile_id","profile_revision_id") REFERENCES "public"."storyteller_profile_revision"("profile_id","id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "story_configuration_reference" ADD CONSTRAINT "story_configuration_reference_configuration_fkey" FOREIGN KEY ("story_id","configuration_revision") REFERENCES "public"."story_configuration"("story_id","revision") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "story_configuration_reference" ADD CONSTRAINT "story_configuration_reference_edition_fkey" FOREIGN KEY ("collection_id","edition") REFERENCES "public"."collection_edition"("collection_id","edition") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "story_member" ADD CONSTRAINT "story_member_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
ALTER TABLE "story_receipt" ADD CONSTRAINT "story_receipt_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE restrict;--> statement-breakpoint
CREATE INDEX "story_configuration_profile_revision_idx" ON "story_configuration" USING btree ("profile_id","profile_revision_id");--> statement-breakpoint
CREATE INDEX "story_configuration_reference_edition_idx" ON "story_configuration_reference" USING btree ("collection_id","edition");--> statement-breakpoint
CREATE INDEX "story_member_user_id_story_id_idx" ON "story_member" USING btree ("user_id","story_id");--> statement-breakpoint
CREATE INDEX "story_receipt_story_id_idx" ON "story_receipt" USING btree ("story_id");
--> statement-breakpoint
-- Immutable history by least privilege (WVW-04). Configuration revisions, their references and receipts are
-- insert-only for the runtime role; the story root keeps UPDATE (current revision, lifecycle) without DELETE.
-- story_member keeps ordinary DML (removeMember deletes the row under the story root lock).
REVOKE UPDATE, DELETE ON TABLE "public"."story_configuration", "public"."story_configuration_reference", "public"."story_receipt" FROM "game_runtime";--> statement-breakpoint
REVOKE DELETE ON TABLE "public"."story" FROM "game_runtime";
