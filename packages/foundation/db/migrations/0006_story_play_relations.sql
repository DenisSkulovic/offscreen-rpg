CREATE TABLE "story_play_admission" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"purpose" text NOT NULL,
	"base_sequence" integer NOT NULL,
	"publication_sequence" integer GENERATED ALWAYS AS (base_sequence + 1) STORED NOT NULL,
	"publication_kind" text GENERATED ALWAYS AS (CASE purpose WHEN 'initialization' THEN 'foundation' ELSE 'passage' END) STORED NOT NULL,
	"publication_provenance" text GENERATED ALWAYS AS (CASE purpose WHEN 'prepared-opening' THEN 'authored' ELSE 'generated' END) STORED NOT NULL,
	"base_kind" text,
	"opening_policy" text,
	"opening_block" text,
	"chosen_option_ordinal" integer,
	"member_id" uuid NOT NULL,
	"configuration_revision" integer NOT NULL,
	"intent" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_play_admission_story_id_base_sequence_key" UNIQUE("story_id","base_sequence"),
	CONSTRAINT "story_play_admission_publication_key" UNIQUE("id","story_id","publication_sequence","publication_kind","publication_provenance"),
	CONSTRAINT "story_play_admission_purpose_check" CHECK (purpose in ('initialization', 'opening', 'continuation', 'prepared-opening')),
	CONSTRAINT "story_play_admission_base_sequence_check" CHECK (base_sequence >= 0),
	CONSTRAINT "story_play_admission_base_zero_check" CHECK ((purpose in ('initialization', 'prepared-opening')) = (base_sequence = 0)),
	CONSTRAINT "story_play_admission_base_kind_check" CHECK (base_kind is not distinct from (CASE purpose WHEN 'opening' THEN 'foundation' WHEN 'continuation' THEN 'passage' END)),
	CONSTRAINT "story_play_admission_opening_policy_check" CHECK ((purpose = 'initialization') = (opening_policy is not null) and (opening_policy is null or opening_policy in ('continue', 'hold'))),
	CONSTRAINT "story_play_admission_opening_block_check" CHECK (opening_block is null or (purpose = 'initialization' and opening_block in ('funding_unavailable', 'consent_expired'))),
	CONSTRAINT "story_play_admission_chosen_option_check" CHECK ((purpose = 'continuation') = (chosen_option_ordinal is not null) and (chosen_option_ordinal is null or chosen_option_ordinal >= 0)),
	CONSTRAINT "story_play_admission_configuration_revision_check" CHECK (configuration_revision >= 1)
);
--> statement-breakpoint
CREATE TABLE "story_play_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"admission_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"status" text NOT NULL,
	"executor_ref" text,
	"sealed_digest" text,
	"sealed_proposal" jsonb,
	"recovery_ref" text,
	"next_event_ordinal" integer DEFAULT 1 NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"terminal_at" timestamp with time zone,
	CONSTRAINT "story_play_attempt_admission_id_ordinal_key" UNIQUE("admission_id","ordinal"),
	CONSTRAINT "story_play_attempt_id_admission_id_key" UNIQUE("id","admission_id"),
	CONSTRAINT "story_play_attempt_status_check" CHECK (status in ('running', 'sealed', 'published', 'failed_known', 'held')),
	CONSTRAINT "story_play_attempt_ordinal_check" CHECK (ordinal >= 1),
	CONSTRAINT "story_play_attempt_sealed_digest_check" CHECK (sealed_digest is null or sealed_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_play_attempt_next_event_ordinal_check" CHECK (next_event_ordinal >= 1)
);
--> statement-breakpoint
CREATE TABLE "story_play_command" (
	"actor_user_id" text NOT NULL,
	"command_key" text NOT NULL,
	"kind" text NOT NULL,
	"intent" text NOT NULL,
	"intent_digest" text NOT NULL,
	"story_id" uuid NOT NULL,
	"admission_id" uuid NOT NULL,
	"attempt_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_play_command_pkey" PRIMARY KEY("actor_user_id","command_key"),
	CONSTRAINT "story_play_command_kind_check" CHECK (kind in ('launch', 'decision', 'opening-start', 'retry')),
	CONSTRAINT "story_play_command_intent_digest_check" CHECK (intent_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_play_command_actor_user_id_check" CHECK (char_length(actor_user_id) between 1 and 256),
	CONSTRAINT "story_play_command_command_key_check" CHECK (char_length(command_key) between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "story_play_content" (
	"story_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"media_type" text NOT NULL,
	"byte_length" integer NOT NULL,
	"encoding" text NOT NULL,
	"base_digest" text,
	"depth" smallint NOT NULL,
	"chain_bytes" integer NOT NULL,
	"payload" "bytea",
	"erased_at" timestamp with time zone,
	"class" text NOT NULL,
	CONSTRAINT "story_play_content_pkey" PRIMARY KEY("story_id","digest"),
	CONSTRAINT "story_play_content_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_play_content_base_digest_check" CHECK (base_digest is null or base_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_play_content_encoding_check" CHECK (encoding in ('raw', 'zstd', 'zstd-delta')),
	CONSTRAINT "story_play_content_class_check" CHECK (class in ('authoritative', 'optional')),
	CONSTRAINT "story_play_content_payload_erased_check" CHECK ((payload is null) = (erased_at is not null)),
	CONSTRAINT "story_play_content_delta_base_check" CHECK (erased_at is not null or (encoding = 'zstd-delta') = (base_digest is not null)),
	CONSTRAINT "story_play_content_depth_check" CHECK (depth between 0 and 32),
	CONSTRAINT "story_play_content_chain_bytes_check" CHECK (chain_bytes >= 0),
	CONSTRAINT "story_play_content_byte_length_check" CHECK (byte_length >= 0),
	CONSTRAINT "story_play_content_media_type_check" CHECK (char_length(media_type) between 1 and 255)
);
--> statement-breakpoint
CREATE TABLE "story_play_tool_effect" (
	"attempt_id" uuid NOT NULL,
	"effect_key" text NOT NULL,
	"ordinal" integer NOT NULL,
	"tool_name" text NOT NULL,
	"tool_version" text NOT NULL,
	"input_digest" text NOT NULL,
	"effective_input_digest" text NOT NULL,
	"status" text NOT NULL,
	"receipt_ref" text,
	"served_observations" jsonb,
	"result_digest" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_play_tool_effect_pkey" PRIMARY KEY("attempt_id","effect_key"),
	CONSTRAINT "story_play_tool_effect_attempt_id_ordinal_key" UNIQUE("attempt_id","ordinal"),
	CONSTRAINT "story_play_tool_effect_status_check" CHECK (status in ('reserved', 'not_invoked', 'invoked', 'ok', 'recoverable', 'denied', 'failed', 'unknown', 'cancelled')),
	CONSTRAINT "story_play_tool_effect_ordinal_check" CHECK (ordinal >= 1),
	CONSTRAINT "story_play_tool_effect_input_digest_check" CHECK (input_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_play_tool_effect_effective_input_digest_check" CHECK (effective_input_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_play_tool_effect_result_digest_check" CHECK (result_digest is null or result_digest ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "story_play_working_revision" (
	"working_set_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision_seq" bigint NOT NULL,
	"story_id" uuid NOT NULL,
	"state" text NOT NULL,
	"content_digest" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_play_working_revision_pkey" PRIMARY KEY("working_set_id","document_id","revision_seq"),
	CONSTRAINT "story_play_working_revision_state_check" CHECK (state in ('live', 'removed', 'discarded')),
	CONSTRAINT "story_play_working_revision_content_digest_check" CHECK ((state = 'live') = (content_digest is not null)),
	CONSTRAINT "story_play_working_revision_seq_check" CHECK (revision_seq >= 1)
);
--> statement-breakpoint
CREATE TABLE "working_file" (
	"working_set_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"base_version_id" uuid,
	"area" text NOT NULL,
	"state" text NOT NULL,
	"path" text COLLATE "C" NOT NULL,
	"current_revision_seq" bigint NOT NULL,
	"revision" bigint NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "working_file_pkey" PRIMARY KEY("working_set_id","document_id"),
	CONSTRAINT "working_file_area_check" CHECK (area in ('candidate', 'scratch')),
	CONSTRAINT "working_file_state_check" CHECK (state in ('live', 'removed', 'discarded')),
	CONSTRAINT "working_file_removed_area_check" CHECK (state <> 'removed' or area = 'candidate'),
	CONSTRAINT "working_file_path_check" CHECK (octet_length(path) between 1 and 1024),
	CONSTRAINT "working_file_revision_check" CHECK (current_revision_seq >= 1 and revision >= 1)
);
--> statement-breakpoint
CREATE TABLE "working_receipt" (
	"working_set_id" uuid NOT NULL,
	"effect_key" text NOT NULL,
	"intent_sha256" text NOT NULL,
	"result" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "working_receipt_pkey" PRIMARY KEY("working_set_id","effect_key"),
	CONSTRAINT "working_receipt_intent_sha256_check" CHECK (intent_sha256 ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "working_set" (
	"id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"collection_id" uuid NOT NULL,
	"base_edition" integer NOT NULL,
	"revision_seq" bigint DEFAULT 0 NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"settled_at" timestamp with time zone,
	CONSTRAINT "working_set_attempt_id_key" UNIQUE("attempt_id"),
	CONSTRAINT "working_set_status_check" CHECK (status in ('open', 'settled', 'closed')),
	CONSTRAINT "working_set_revision_seq_check" CHECK (revision_seq >= 0)
);
--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_member_id_fkey" FOREIGN KEY ("member_id") REFERENCES "public"."story_member"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_admission" ADD CONSTRAINT "story_play_admission_configuration_fkey" FOREIGN KEY ("story_id","configuration_revision") REFERENCES "public"."story_configuration"("story_id","revision") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_attempt" ADD CONSTRAINT "story_play_attempt_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "public"."story_play_admission"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_command" ADD CONSTRAINT "story_play_command_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_command" ADD CONSTRAINT "story_play_command_admission_id_fkey" FOREIGN KEY ("admission_id") REFERENCES "public"."story_play_admission"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_command" ADD CONSTRAINT "story_play_command_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."story_play_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_content" ADD CONSTRAINT "story_play_content_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_content" ADD CONSTRAINT "story_play_content_base_fkey" FOREIGN KEY ("story_id","base_digest") REFERENCES "public"."story_play_content"("story_id","digest") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_tool_effect" ADD CONSTRAINT "story_play_tool_effect_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."story_play_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_working_revision" ADD CONSTRAINT "story_play_working_revision_file_fkey" FOREIGN KEY ("working_set_id","document_id") REFERENCES "public"."working_file"("working_set_id","document_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_play_working_revision" ADD CONSTRAINT "story_play_working_revision_content_fkey" FOREIGN KEY ("story_id","content_digest") REFERENCES "public"."story_play_content"("story_id","digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_file" ADD CONSTRAINT "working_file_working_set_id_fkey" FOREIGN KEY ("working_set_id") REFERENCES "public"."working_set"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_receipt" ADD CONSTRAINT "working_receipt_working_set_id_fkey" FOREIGN KEY ("working_set_id") REFERENCES "public"."working_set"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_set" ADD CONSTRAINT "working_set_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."story_play_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "working_set" ADD CONSTRAINT "working_set_base_edition_fkey" FOREIGN KEY ("collection_id","base_edition") REFERENCES "public"."collection_edition"("collection_id","edition") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "story_play_attempt_one_live_key" ON "story_play_attempt" USING btree ("admission_id") WHERE status in ('running', 'sealed');--> statement-breakpoint
CREATE INDEX "story_play_command_story_id_idx" ON "story_play_command" USING btree ("story_id");--> statement-breakpoint
CREATE INDEX "story_play_command_admission_id_idx" ON "story_play_command" USING btree ("admission_id");--> statement-breakpoint
CREATE INDEX "story_play_content_base_idx" ON "story_play_content" USING btree ("story_id","base_digest");--> statement-breakpoint
CREATE INDEX "story_play_working_revision_content_idx" ON "story_play_working_revision" USING btree ("story_id","content_digest");--> statement-breakpoint
CREATE UNIQUE INDEX "working_file_live_path_key" ON "working_file" USING btree ("working_set_id","area","path") WHERE state = 'live';--> statement-breakpoint
ALTER TABLE "story_play_content" ALTER COLUMN "payload" SET STORAGE EXTERNAL;--> statement-breakpoint
-- Nothing in Story Play is deleted by the runtime role (whole-story deletion belongs to a future privileged owner).
-- Command receipts and working revisions are insert-only; content may change only the encoding, erasure and
-- class columns (row locks need the column grant).
REVOKE DELETE ON TABLE "public"."story_play_admission", "public"."story_play_attempt", "public"."working_set", "public"."working_file", "public"."working_receipt", "public"."story_play_tool_effect" FROM "game_runtime";--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "public"."story_play_command", "public"."story_play_working_revision" FROM "game_runtime";--> statement-breakpoint
REVOKE UPDATE, DELETE ON TABLE "public"."story_play_content" FROM "game_runtime";--> statement-breakpoint
GRANT UPDATE ("encoding", "base_digest", "depth", "chain_bytes", "payload", "erased_at", "class") ON TABLE "public"."story_play_content" TO "game_runtime";
