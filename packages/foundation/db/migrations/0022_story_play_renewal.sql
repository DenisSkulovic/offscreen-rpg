CREATE TABLE "story_attempt" (
	"id" uuid PRIMARY KEY NOT NULL,
	"step_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"state" text NOT NULL,
	"failure_reason" text,
	"actor_id" text NOT NULL,
	"operation_id" uuid NOT NULL,
	"cap_microusd" bigint NOT NULL,
	"execution_ref" text,
	"cancel_requested_at" timestamp with time zone,
	"start_deadline" timestamp with time zone NOT NULL,
	"started_at" timestamp with time zone,
	"proposal" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_attempt_step_id_number_key" UNIQUE("step_id","number"),
	CONSTRAINT "story_attempt_state_check" CHECK (state in ('admitted', 'running', 'sealed', 'published', 'failed', 'held', 'fenced')),
	CONSTRAINT "story_attempt_number_check" CHECK (number >= 1),
	CONSTRAINT "story_attempt_cap_check" CHECK (cap_microusd > 0),
	CONSTRAINT "story_attempt_failure_reason_check" CHECK ((state = 'failed') = (failure_reason is not null)),
	CONSTRAINT "story_attempt_failure_reason_value_check" CHECK (failure_reason is null or failure_reason in ('work_limit', 'deadline', 'invalid_proposal', 'model_failure', 'cancelled'))
);
--> statement-breakpoint
CREATE TABLE "story_choice" (
	"story_id" uuid NOT NULL,
	"passage" integer NOT NULL,
	"option" integer NOT NULL,
	"actor_id" text NOT NULL,
	"step_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_choice_pkey" PRIMARY KEY("story_id","passage"),
	CONSTRAINT "story_choice_option_check" CHECK (option >= 0)
);
--> statement-breakpoint
CREATE TABLE "story_document_class" (
	"library_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"class" text NOT NULL,
	CONSTRAINT "story_document_class_pkey" PRIMARY KEY("library_id","document_id"),
	CONSTRAINT "story_document_class_class_check" CHECK (class in ('spoiler_sensitive', 'ordinary'))
);
--> statement-breakpoint
CREATE TABLE "story_inspection_audit" (
	"id" uuid PRIMARY KEY NOT NULL,
	"developer_id" text NOT NULL,
	"story_id" uuid NOT NULL,
	"subject" text NOT NULL,
	"granted" boolean NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_inspection_audit_subject_check" CHECK (char_length(subject) between 1 and 256)
);
--> statement-breakpoint
CREATE TABLE "story_model_call" (
	"id" uuid PRIMARY KEY NOT NULL,
	"attempt_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"deadline" timestamp with time zone NOT NULL,
	"input_text_id" uuid NOT NULL,
	"reservation_key" text NOT NULL,
	"physical_attempt_key" text,
	"state" text NOT NULL,
	"result_text_id" uuid,
	"result_digest" text,
	"evidence" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_model_call_attempt_id_ordinal_key" UNIQUE("attempt_id","ordinal"),
	CONSTRAINT "story_model_call_ordinal_check" CHECK (ordinal >= 1),
	CONSTRAINT "story_model_call_state_check" CHECK (char_length(state) between 1 and 64),
	CONSTRAINT "story_model_call_result_digest_check" CHECK (result_digest is null or result_digest ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "story_passage" (
	"story_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"title" text NOT NULL,
	"text_id" uuid NOT NULL,
	"options" jsonb NOT NULL,
	"provenance" text NOT NULL,
	"profile_revision" integer,
	"settings" jsonb NOT NULL,
	"library_edition" integer,
	"at_hand" jsonb NOT NULL,
	"step_id" uuid,
	"published_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_passage_pkey" PRIMARY KEY("story_id","number"),
	CONSTRAINT "story_passage_number_check" CHECK (number >= 1),
	CONSTRAINT "story_passage_provenance_check" CHECK (provenance in ('generated', 'authored')),
	CONSTRAINT "story_passage_options_check" CHECK (jsonb_typeof(options) = 'array' and jsonb_array_length(options) <= 8),
	CONSTRAINT "story_passage_at_hand_check" CHECK (jsonb_typeof(at_hand) = 'array' and jsonb_array_length(at_hand) <= 20),
	CONSTRAINT "story_passage_authored_step_check" CHECK ((provenance = 'authored') = (step_id is null))
);
--> statement-breakpoint
CREATE TABLE "story_setting" (
	"story_id" uuid PRIMARY KEY NOT NULL,
	"mode" text NOT NULL,
	"inspect" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_setting_mode_check" CHECK (mode in ('live', 'scripted'))
);
--> statement-breakpoint
CREATE TABLE "story_step" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"base" integer NOT NULL,
	"kind" text NOT NULL,
	"configuration_revision" integer NOT NULL,
	"capture" jsonb NOT NULL,
	"published_passage" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_step_story_id_base_key" UNIQUE("story_id","base"),
	CONSTRAINT "story_step_story_id_published_passage_key" UNIQUE("story_id","published_passage"),
	CONSTRAINT "story_step_kind_check" CHECK (kind in ('opening', 'continuation')),
	CONSTRAINT "story_step_base_check" CHECK (base >= 0),
	CONSTRAINT "story_step_opening_base_check" CHECK ((kind = 'opening') = (base = 0))
);
--> statement-breakpoint
CREATE TABLE "story_text" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"byte_length" integer NOT NULL,
	"encoding" text NOT NULL,
	"base_id" uuid,
	"depth" smallint NOT NULL,
	"chain_bytes" integer NOT NULL,
	"payload" "bytea",
	"erased_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_text_digest_check" CHECK (digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_text_encoding_check" CHECK (encoding in ('raw', 'zstd', 'zstd-delta')),
	CONSTRAINT "story_text_payload_erased_check" CHECK ((payload is null) = (erased_at is not null)),
	CONSTRAINT "story_text_delta_base_check" CHECK (erased_at is not null or (encoding = 'zstd-delta') = (base_id is not null)),
	CONSTRAINT "story_text_depth_check" CHECK (depth between 0 and 32),
	CONSTRAINT "story_text_chain_bytes_check" CHECK (chain_bytes >= 0),
	CONSTRAINT "story_text_byte_length_check" CHECK (byte_length >= 0)
);
--> statement-breakpoint
CREATE TABLE "story_tool_call" (
	"attempt_id" uuid NOT NULL,
	"effect_key" text NOT NULL,
	"tool" text NOT NULL,
	"input_digest" text NOT NULL,
	"state" text NOT NULL,
	"result_text_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_tool_call_pkey" PRIMARY KEY("attempt_id","effect_key"),
	CONSTRAINT "story_tool_call_input_digest_check" CHECK (input_digest ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "story_tool_call_state_check" CHECK (state in ('applied', 'not_invoked', 'unknown')),
	CONSTRAINT "story_tool_call_tool_check" CHECK (char_length(tool) between 1 and 64)
);
--> statement-breakpoint
CREATE TABLE "story_workspace_revision" (
	"step_id" uuid NOT NULL,
	"path" text NOT NULL,
	"revision" integer NOT NULL,
	"text_id" uuid,
	"deleted" boolean DEFAULT false NOT NULL,
	"attempt_id" uuid NOT NULL,
	"tool_call_key" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "story_workspace_revision_pkey" PRIMARY KEY("step_id","path","revision"),
	CONSTRAINT "story_workspace_revision_revision_check" CHECK (revision >= 1),
	CONSTRAINT "story_workspace_revision_deleted_check" CHECK (deleted = (text_id is null))
);
--> statement-breakpoint
ALTER TABLE "story_attempt" ADD CONSTRAINT "story_attempt_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "public"."story_step"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_attempt" ADD CONSTRAINT "story_attempt_operation_id_fkey" FOREIGN KEY ("operation_id") REFERENCES "public"."usage_operation"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_choice" ADD CONSTRAINT "story_choice_passage_fkey" FOREIGN KEY ("story_id","passage") REFERENCES "public"."story_passage"("story_id","number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_choice" ADD CONSTRAINT "story_choice_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "public"."story_step"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_document_class" ADD CONSTRAINT "story_document_class_document_id_fkey" FOREIGN KEY ("document_id") REFERENCES "public"."collection_document"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_inspection_audit" ADD CONSTRAINT "story_inspection_audit_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_model_call" ADD CONSTRAINT "story_model_call_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."story_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_model_call" ADD CONSTRAINT "story_model_call_input_text_id_fkey" FOREIGN KEY ("input_text_id") REFERENCES "public"."story_text"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_model_call" ADD CONSTRAINT "story_model_call_result_text_id_fkey" FOREIGN KEY ("result_text_id") REFERENCES "public"."story_text"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_passage" ADD CONSTRAINT "story_passage_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_passage" ADD CONSTRAINT "story_passage_text_id_fkey" FOREIGN KEY ("text_id") REFERENCES "public"."story_text"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_passage" ADD CONSTRAINT "story_passage_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "public"."story_step"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_setting" ADD CONSTRAINT "story_setting_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_configuration_fkey" FOREIGN KEY ("story_id","configuration_revision") REFERENCES "public"."story_configuration"("story_id","revision") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_step" ADD CONSTRAINT "story_step_published_passage_fkey" FOREIGN KEY ("story_id","published_passage") REFERENCES "public"."story_passage"("story_id","number") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_text" ADD CONSTRAINT "story_text_story_id_fkey" FOREIGN KEY ("story_id") REFERENCES "public"."story"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_text" ADD CONSTRAINT "story_text_base_id_fkey" FOREIGN KEY ("base_id") REFERENCES "public"."story_text"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_tool_call" ADD CONSTRAINT "story_tool_call_attempt_id_fkey" FOREIGN KEY ("attempt_id") REFERENCES "public"."story_attempt"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_tool_call" ADD CONSTRAINT "story_tool_call_result_text_id_fkey" FOREIGN KEY ("result_text_id") REFERENCES "public"."story_text"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_workspace_revision" ADD CONSTRAINT "story_workspace_revision_step_id_fkey" FOREIGN KEY ("step_id") REFERENCES "public"."story_step"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_workspace_revision" ADD CONSTRAINT "story_workspace_revision_text_id_fkey" FOREIGN KEY ("text_id") REFERENCES "public"."story_text"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "story_workspace_revision" ADD CONSTRAINT "story_workspace_revision_tool_call_fkey" FOREIGN KEY ("attempt_id","tool_call_key") REFERENCES "public"."story_tool_call"("attempt_id","effect_key") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "story_attempt_operation_id_idx" ON "story_attempt" USING btree ("operation_id");--> statement-breakpoint
CREATE UNIQUE INDEX "story_attempt_one_non_final_idx" ON "story_attempt" USING btree ("step_id") WHERE state in ('admitted', 'running', 'sealed', 'held');--> statement-breakpoint
CREATE INDEX "story_attempt_recovery_idx" ON "story_attempt" USING btree ("state","start_deadline") WHERE state in ('admitted', 'running', 'sealed', 'held');--> statement-breakpoint
CREATE INDEX "story_inspection_audit_story_id_occurred_at_idx" ON "story_inspection_audit" USING btree ("story_id","occurred_at");--> statement-breakpoint
CREATE INDEX "story_model_call_attempt_id_state_idx" ON "story_model_call" USING btree ("attempt_id","state");--> statement-breakpoint
CREATE INDEX "story_passage_story_id_number_desc_idx" ON "story_passage" USING btree ("story_id","number" DESC NULLS LAST);--> statement-breakpoint
CREATE INDEX "story_text_story_id_idx" ON "story_text" USING btree ("story_id");--> statement-breakpoint
CREATE INDEX "story_text_base_id_idx" ON "story_text" USING btree ("base_id");--> statement-breakpoint
CREATE INDEX "story_workspace_revision_step_id_revision_idx" ON "story_workspace_revision" USING btree ("step_id","revision");--> statement-breakpoint
ALTER TABLE "story_text" ALTER COLUMN "payload" SET STORAGE EXTERNAL;--> statement-breakpoint
-- Nothing the renewal stores is deleted by the runtime role, except an `unknown` tool call row that recovery
-- proves unapplied (SP-112); a row a revision references cannot be deleted (foreign key). Passages, choices, workspace revisions,
-- inspection audit rows and document classes and the story setting are insert-only (SP-161); text changes only by erasure.
REVOKE DELETE ON TABLE "public"."story_passage", "public"."story_choice", "public"."story_setting", "public"."story_step", "public"."story_attempt", "public"."story_model_call", "public"."story_workspace_revision", "public"."story_document_class", "public"."story_inspection_audit", "public"."story_text" FROM "game_runtime";--> statement-breakpoint
REVOKE UPDATE ON TABLE "public"."story_passage", "public"."story_choice", "public"."story_setting", "public"."story_workspace_revision", "public"."story_document_class", "public"."story_inspection_audit", "public"."story_text", "public"."story_step", "public"."story_attempt" FROM "game_runtime";--> statement-breakpoint
GRANT UPDATE ("base_id", "payload", "erased_at") ON TABLE "public"."story_text" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("published_passage") ON TABLE "public"."story_step" TO "game_runtime";--> statement-breakpoint
GRANT UPDATE ("state", "failure_reason", "execution_ref", "started_at", "proposal", "cancel_requested_at", "updated_at") ON TABLE "public"."story_attempt" TO "game_runtime";
