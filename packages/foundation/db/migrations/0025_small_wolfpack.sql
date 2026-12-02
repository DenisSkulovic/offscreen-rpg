CREATE TABLE "library_active_artifact" (
	"stage_id" uuid NOT NULL,
	"artifact_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"target_path" text COLLATE "C",
	"target_slot_id" uuid,
	CONSTRAINT "library_active_artifact_pkey" PRIMARY KEY("stage_id","artifact_id")
);
--> statement-breakpoint
CREATE TABLE "library_adoption" (
	"stage_id" uuid PRIMARY KEY NOT NULL,
	"receipt_id" uuid NOT NULL,
	"receipt_digest" text NOT NULL,
	"preparation_id" uuid NOT NULL,
	"admitted_library_id" uuid NOT NULL,
	"admitted_ordinal" integer NOT NULL,
	"admitted_root_id" uuid NOT NULL,
	"passage_library_id" uuid NOT NULL,
	"passage_slot_id" uuid NOT NULL,
	"passage_member_version_id" uuid NOT NULL,
	CONSTRAINT "library_adoption_receipt_id" UNIQUE("receipt_id"),
	CONSTRAINT "library_adoption_receipt_digest" UNIQUE("receipt_digest"),
	CONSTRAINT "library_adoption_receipt_digest_hex" CHECK ("library_adoption"."receipt_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_adoption_admitted_ordinal" CHECK ("library_adoption"."admitted_ordinal" >= 0 AND "library_adoption"."admitted_ordinal" <= $1)
);
--> statement-breakpoint
CREATE TABLE "library_artifact_version" (
	"stage_id" uuid NOT NULL,
	"artifact_id" uuid NOT NULL,
	"version_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"scope_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"generation" bigint NOT NULL,
	"target_path" text COLLATE "C",
	"target_slot_id" uuid,
	"target_base_library_id" uuid,
	"target_base_slot_id" uuid,
	"target_base_version_id" uuid,
	"base_root_library_id" uuid,
	"base_root_ordinal" integer,
	"base_root_id" uuid,
	"metadata" jsonb NOT NULL,
	"creating_invocation_id" uuid NOT NULL,
	CONSTRAINT "library_artifact_version_pkey" PRIMARY KEY("stage_id","artifact_id","version_id"),
	CONSTRAINT "library_artifact_version_version_id" UNIQUE("version_id"),
	CONSTRAINT "library_artifact_version_kind" CHECK ("library_artifact_version"."kind" IN ('scratch', 'candidate')),
	CONSTRAINT "library_artifact_version_generation" CHECK ("library_artifact_version"."generation" >= 1 AND "library_artifact_version"."generation" <= $1),
	CONSTRAINT "library_artifact_version_base_root_all_or_none" CHECK (("library_artifact_version"."base_root_library_id" IS NULL AND "library_artifact_version"."base_root_ordinal" IS NULL AND "library_artifact_version"."base_root_id" IS NULL) OR ("library_artifact_version"."base_root_library_id" IS NOT NULL AND "library_artifact_version"."base_root_ordinal" IS NOT NULL AND "library_artifact_version"."base_root_id" IS NOT NULL)),
	CONSTRAINT "library_artifact_version_target_base_all_or_none" CHECK (("library_artifact_version"."target_base_library_id" IS NULL AND "library_artifact_version"."target_base_slot_id" IS NULL AND "library_artifact_version"."target_base_version_id" IS NULL) OR ("library_artifact_version"."target_base_library_id" IS NOT NULL AND "library_artifact_version"."target_base_slot_id" IS NOT NULL AND "library_artifact_version"."target_base_version_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "library_attachment" (
	"set_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"alias" text NOT NULL,
	"purpose" text NOT NULL,
	"release_id" uuid NOT NULL,
	CONSTRAINT "library_attachment_pkey" PRIMARY KEY("set_id","id"),
	CONSTRAINT "library_attachment_set_id_alias" UNIQUE("set_id","alias"),
	CONSTRAINT "library_attachment_purpose" CHECK ("library_attachment"."purpose" IN ('world', 'rules'))
);
--> statement-breakpoint
CREATE TABLE "library_attachment_grant" (
	"set_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	"grant_id" uuid NOT NULL,
	"state" text NOT NULL,
	"epoch" integer NOT NULL,
	CONSTRAINT "library_attachment_grant_pkey" PRIMARY KEY("set_id","attachment_id"),
	CONSTRAINT "library_attachment_grant_grant_id" UNIQUE("grant_id"),
	CONSTRAINT "library_attachment_grant_state" CHECK ("library_attachment_grant"."state" IN ('active', 'revoked')),
	CONSTRAINT "library_attachment_grant_epoch" CHECK ("library_attachment_grant"."epoch" >= 1 AND "library_attachment_grant"."epoch" <= $1)
);
--> statement-breakpoint
CREATE TABLE "library_attachment_set" (
	"id" uuid PRIMARY KEY NOT NULL,
	"story_library_id" uuid NOT NULL,
	"digest" text NOT NULL,
	"format" text NOT NULL,
	"story_attachment_id" uuid NOT NULL,
	CONSTRAINT "library_attachment_set_story_library_id" UNIQUE("story_library_id"),
	CONSTRAINT "library_attachment_set_id_story_library_id" UNIQUE("id","story_library_id"),
	CONSTRAINT "library_attachment_set_digest_hex" CHECK ("library_attachment_set"."digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "library_budget_charge" (
	"id" uuid PRIMARY KEY NOT NULL,
	"budget_id" uuid NOT NULL,
	"charge_kind" text NOT NULL,
	"logical_key" uuid NOT NULL,
	"binding_canonical" text NOT NULL,
	"binding_digest" text NOT NULL,
	"units" integer NOT NULL,
	"charged_bytes" bigint NOT NULL,
	CONSTRAINT "library_budget_charge_budget_kind_logical_key" UNIQUE("budget_id","charge_kind","logical_key"),
	CONSTRAINT "library_budget_charge_binding_digest_hex" CHECK ("library_budget_charge"."binding_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_budget_charge_kind" CHECK ("library_budget_charge"."charge_kind" IN ('opening', 'reference', 'operation')),
	CONSTRAINT "library_budget_charge_units" CHECK ("library_budget_charge"."units" >= 0 AND "library_budget_charge"."units" <= 33),
	CONSTRAINT "library_budget_charge_charged_bytes" CHECK ("library_budget_charge"."charged_bytes" >= 0)
);
--> statement-breakpoint
CREATE TABLE "library_collection" (
	"id" uuid PRIMARY KEY NOT NULL,
	"scope_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"campaign_id" uuid,
	"owner_id" text,
	"reference_purpose" text,
	CONSTRAINT "library_collection_scope_id" UNIQUE("scope_id"),
	CONSTRAINT "library_collection_id_scope_id" UNIQUE("id","scope_id"),
	CONSTRAINT "library_collection_campaign_id" UNIQUE("campaign_id"),
	CONSTRAINT "library_collection_kind" CHECK ("library_collection"."kind" IN ('story', 'reference')),
	CONSTRAINT "library_collection_kind_binding" CHECK (("library_collection"."kind" = 'story' AND "library_collection"."campaign_id" IS NOT NULL AND "library_collection"."reference_purpose" IS NULL AND "library_collection"."owner_id" IS NULL) OR ("library_collection"."kind" = 'reference' AND "library_collection"."campaign_id" IS NULL AND "library_collection"."reference_purpose" IS NOT NULL AND "library_collection"."owner_id" IS NOT NULL)),
	CONSTRAINT "library_collection_reference_purpose" CHECK ("library_collection"."reference_purpose" IS NULL OR "library_collection"."reference_purpose" IN ('world', 'rules'))
);
--> statement-breakpoint
CREATE TABLE "library_fixture_budget" (
	"id" uuid PRIMARY KEY NOT NULL,
	"max_opening_intents" integer NOT NULL,
	"max_operation_keys" integer NOT NULL,
	"max_reference_intents" integer NOT NULL,
	"max_write_units" integer NOT NULL,
	"max_logical_bytes" bigint NOT NULL,
	"opening_count" integer NOT NULL,
	"operation_count" integer NOT NULL,
	"reference_count" integer NOT NULL,
	"write_units_charged" integer NOT NULL,
	"logical_bytes_charged" bigint NOT NULL,
	CONSTRAINT "library_fixture_budget_max_opening_intents" CHECK ("library_fixture_budget"."max_opening_intents" >= 0 AND "library_fixture_budget"."max_opening_intents" <= $1),
	CONSTRAINT "library_fixture_budget_max_operation_keys" CHECK ("library_fixture_budget"."max_operation_keys" >= 0 AND "library_fixture_budget"."max_operation_keys" <= $1),
	CONSTRAINT "library_fixture_budget_max_reference_intents" CHECK ("library_fixture_budget"."max_reference_intents" >= 0 AND "library_fixture_budget"."max_reference_intents" <= $1),
	CONSTRAINT "library_fixture_budget_max_write_units" CHECK ("library_fixture_budget"."max_write_units" >= 0 AND "library_fixture_budget"."max_write_units" <= $1),
	CONSTRAINT "library_fixture_budget_max_logical_bytes" CHECK ("library_fixture_budget"."max_logical_bytes" >= 0),
	CONSTRAINT "library_fixture_budget_opening_count" CHECK ("library_fixture_budget"."opening_count" >= 0 AND "library_fixture_budget"."opening_count" <= "library_fixture_budget"."max_opening_intents"),
	CONSTRAINT "library_fixture_budget_operation_count" CHECK ("library_fixture_budget"."operation_count" >= 0 AND "library_fixture_budget"."operation_count" <= "library_fixture_budget"."max_operation_keys"),
	CONSTRAINT "library_fixture_budget_reference_count" CHECK ("library_fixture_budget"."reference_count" >= 0 AND "library_fixture_budget"."reference_count" <= "library_fixture_budget"."max_reference_intents"),
	CONSTRAINT "library_fixture_budget_write_units_charged" CHECK ("library_fixture_budget"."write_units_charged" >= 0 AND "library_fixture_budget"."write_units_charged" <= "library_fixture_budget"."max_write_units"),
	CONSTRAINT "library_fixture_budget_logical_bytes_charged" CHECK ("library_fixture_budget"."logical_bytes_charged" >= 0 AND "library_fixture_budget"."logical_bytes_charged" <= "library_fixture_budget"."max_logical_bytes")
);
--> statement-breakpoint
CREATE TABLE "library_member_slot" (
	"library_id" uuid NOT NULL,
	"id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"path" text COLLATE "C" NOT NULL,
	"born_ordinal" integer NOT NULL,
	CONSTRAINT "library_member_slot_pkey" PRIMARY KEY("library_id","id"),
	CONSTRAINT "library_member_slot_library_id_path" UNIQUE("library_id","path"),
	CONSTRAINT "library_member_slot_library_id_scope_id_document_id" UNIQUE("library_id","scope_id","document_id"),
	CONSTRAINT "library_member_slot_library_id_id_scope_id_document_id" UNIQUE("library_id","id","scope_id","document_id"),
	CONSTRAINT "library_member_slot_born_ordinal" CHECK ("library_member_slot"."born_ordinal" >= 0 AND "library_member_slot"."born_ordinal" <= $1)
);
--> statement-breakpoint
CREATE TABLE "library_member_version" (
	"library_id" uuid NOT NULL,
	"slot_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision_id" uuid NOT NULL,
	"generation" bigint NOT NULL,
	"title" text NOT NULL,
	"role" text NOT NULL,
	"authority" text NOT NULL,
	"visibility" text NOT NULL,
	"provenance" jsonb NOT NULL,
	CONSTRAINT "library_member_version_pkey" PRIMARY KEY("library_id","slot_id","ordinal"),
	CONSTRAINT "library_member_version_id" UNIQUE("id"),
	CONSTRAINT "library_member_version_library_id_slot_id_id" UNIQUE("library_id","slot_id","id"),
	CONSTRAINT "library_member_version_ordinal" CHECK ("library_member_version"."ordinal" >= 0 AND "library_member_version"."ordinal" <= $1),
	CONSTRAINT "library_member_version_generation" CHECK ("library_member_version"."generation" >= 1 AND "library_member_version"."generation" <= $1)
);
--> statement-breakpoint
CREATE TABLE "library_mutation" (
	"stage_id" uuid NOT NULL,
	"invocation_id" uuid NOT NULL,
	"request_digest" text NOT NULL,
	"request_canonical" text NOT NULL,
	"scope_id" uuid NOT NULL,
	"namespace_digest" text NOT NULL,
	"expected_fence" integer NOT NULL,
	"reserved_artifact_id" uuid,
	"reserved_document_id" uuid,
	"reserved_artifact_version_id" uuid,
	"base_artifact_id" uuid,
	"base_artifact_version_id" uuid,
	"base_library_id" uuid,
	"base_slot_id" uuid,
	"base_member_version_id" uuid,
	"status" text NOT NULL,
	"settled_fence" integer,
	"settled_digest" text,
	"outcome_code" text,
	"attempt_count" integer NOT NULL,
	"permit_state" jsonb NOT NULL,
	CONSTRAINT "library_mutation_pkey" PRIMARY KEY("stage_id","invocation_id"),
	CONSTRAINT "library_mutation_request_digest_hex" CHECK ("library_mutation"."request_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_mutation_namespace_digest_hex" CHECK ("library_mutation"."namespace_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_mutation_expected_fence" CHECK ("library_mutation"."expected_fence" >= 0 AND "library_mutation"."expected_fence" <= $1),
	CONSTRAINT "library_mutation_settled_fence" CHECK ("library_mutation"."settled_fence" IS NULL OR ("library_mutation"."settled_fence" >= 0 AND "library_mutation"."settled_fence" <= $1)),
	CONSTRAINT "library_mutation_settled_digest_hex" CHECK ("library_mutation"."settled_digest" IS NULL OR "library_mutation"."settled_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_mutation_attempt_count" CHECK ("library_mutation"."attempt_count" >= 0 AND "library_mutation"."attempt_count" <= 2),
	CONSTRAINT "library_mutation_status" CHECK ("library_mutation"."status" IN ('pending', 'applied', 'discarded', 'refused', 'quarantined')),
	CONSTRAINT "library_mutation_base_artifact_all_or_none" CHECK (("library_mutation"."base_artifact_id" IS NULL AND "library_mutation"."base_artifact_version_id" IS NULL) OR ("library_mutation"."base_artifact_id" IS NOT NULL AND "library_mutation"."base_artifact_version_id" IS NOT NULL)),
	CONSTRAINT "library_mutation_base_member_all_or_none" CHECK (("library_mutation"."base_library_id" IS NULL AND "library_mutation"."base_slot_id" IS NULL AND "library_mutation"."base_member_version_id" IS NULL) OR ("library_mutation"."base_library_id" IS NOT NULL AND "library_mutation"."base_slot_id" IS NOT NULL AND "library_mutation"."base_member_version_id" IS NOT NULL))
);
--> statement-breakpoint
CREATE TABLE "library_opening_preparation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"reserved_campaign_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"client_key" text NOT NULL,
	"request_digest" text NOT NULL,
	"request_canonical" text NOT NULL,
	"reserved_operation_id" uuid NOT NULL,
	"reserved_mission_id" uuid NOT NULL,
	"reserved_scene_id" uuid NOT NULL,
	"reserved_library_id" uuid NOT NULL,
	"reserved_genesis_root_id" uuid NOT NULL,
	"reserved_attachment_set_id" uuid NOT NULL,
	"reserved_story_attachment_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"namespace_digest" text NOT NULL,
	"budget_id" uuid NOT NULL,
	"source_grant_selection" jsonb NOT NULL,
	"status" text NOT NULL,
	"verified_preparation_digest" text,
	"attempt_count" integer NOT NULL,
	"permit_state" jsonb NOT NULL,
	CONSTRAINT "library_opening_preparation_reserved_campaign_id" UNIQUE("reserved_campaign_id"),
	CONSTRAINT "library_opening_preparation_owner_client_key" UNIQUE("owner_id","client_key"),
	CONSTRAINT "library_opening_preparation_request_digest_hex" CHECK ("library_opening_preparation"."request_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_opening_preparation_namespace_digest_hex" CHECK ("library_opening_preparation"."namespace_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_opening_preparation_verified_preparation_digest_hex" CHECK ("library_opening_preparation"."verified_preparation_digest" IS NULL OR "library_opening_preparation"."verified_preparation_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_opening_preparation_attempt_count" CHECK ("library_opening_preparation"."attempt_count" >= 0 AND "library_opening_preparation"."attempt_count" <= 2),
	CONSTRAINT "library_opening_preparation_status" CHECK ("library_opening_preparation"."status" IN ('reserved', 'verified', 'admitted', 'refused', 'quarantined'))
);
--> statement-breakpoint
CREATE TABLE "library_preparation" (
	"stage_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"seal_id" uuid NOT NULL,
	"scope_id" uuid NOT NULL,
	"namespace_digest" text NOT NULL,
	"request_canonical" text NOT NULL,
	"request_digest" text NOT NULL,
	"result_ref_id" uuid NOT NULL,
	"result_digest" text NOT NULL,
	"body_ref_id" uuid NOT NULL,
	"body_digest" text NOT NULL,
	"reserved_root_id" uuid NOT NULL,
	"reserved_passage_slot_id" uuid NOT NULL,
	"reserved_passage_member_version_id" uuid NOT NULL,
	"sparse_delta" jsonb NOT NULL,
	"status" text NOT NULL,
	"verified_receipt_digest" text,
	"attempt_count" integer NOT NULL,
	"permit_state" jsonb NOT NULL,
	CONSTRAINT "library_preparation_id" UNIQUE("id"),
	CONSTRAINT "library_preparation_stage_id_id" UNIQUE("stage_id","id"),
	CONSTRAINT "library_preparation_namespace_digest_hex" CHECK ("library_preparation"."namespace_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_preparation_request_digest_hex" CHECK ("library_preparation"."request_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_preparation_result_digest_hex" CHECK ("library_preparation"."result_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_preparation_body_digest_hex" CHECK ("library_preparation"."body_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_preparation_verified_receipt_digest_hex" CHECK ("library_preparation"."verified_receipt_digest" IS NULL OR "library_preparation"."verified_receipt_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_preparation_attempt_count" CHECK ("library_preparation"."attempt_count" >= 0 AND "library_preparation"."attempt_count" <= 2),
	CONSTRAINT "library_preparation_status" CHECK ("library_preparation"."status" IN ('reserved', 'verified', 'quarantined'))
);
--> statement-breakpoint
CREATE TABLE "library_reference_preparation" (
	"id" uuid PRIMARY KEY NOT NULL,
	"author_id" text NOT NULL,
	"client_key" text NOT NULL,
	"library_id" uuid NOT NULL,
	"reference_purpose" text NOT NULL,
	"scope_id" uuid NOT NULL,
	"namespace_digest" text NOT NULL,
	"parent_library_id" uuid,
	"parent_ordinal" integer,
	"parent_root_id" uuid,
	"reserved_root_id" uuid NOT NULL,
	"reserved_release_id" uuid NOT NULL,
	"release_label" text NOT NULL,
	"request_canonical" text NOT NULL,
	"request_digest" text NOT NULL,
	"expected_author_binding" jsonb NOT NULL,
	"budget_id" uuid NOT NULL,
	"status" text NOT NULL,
	"verified_receipt_digest" text,
	"attempt_count" integer NOT NULL,
	"permit_state" jsonb NOT NULL,
	CONSTRAINT "library_reference_preparation_reserved_root_id" UNIQUE("reserved_root_id"),
	CONSTRAINT "library_reference_preparation_reserved_release_id" UNIQUE("reserved_release_id"),
	CONSTRAINT "library_reference_preparation_reference_purpose" CHECK ("library_reference_preparation"."reference_purpose" IN ('world', 'rules')),
	CONSTRAINT "library_reference_preparation_namespace_digest_hex" CHECK ("library_reference_preparation"."namespace_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_reference_preparation_request_digest_hex" CHECK ("library_reference_preparation"."request_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_reference_preparation_verified_receipt_digest_hex" CHECK ("library_reference_preparation"."verified_receipt_digest" IS NULL OR "library_reference_preparation"."verified_receipt_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_reference_preparation_parent_all_or_none" CHECK (("library_reference_preparation"."parent_library_id" IS NULL AND "library_reference_preparation"."parent_ordinal" IS NULL AND "library_reference_preparation"."parent_root_id" IS NULL) OR ("library_reference_preparation"."parent_library_id" IS NOT NULL AND "library_reference_preparation"."parent_ordinal" IS NOT NULL AND "library_reference_preparation"."parent_root_id" IS NOT NULL)),
	CONSTRAINT "library_reference_preparation_parent_ordinal" CHECK ("library_reference_preparation"."parent_ordinal" IS NULL OR ("library_reference_preparation"."parent_ordinal" >= 0 AND "library_reference_preparation"."parent_ordinal" <= $1)),
	CONSTRAINT "library_reference_preparation_attempt_count" CHECK ("library_reference_preparation"."attempt_count" >= 0 AND "library_reference_preparation"."attempt_count" <= 2),
	CONSTRAINT "library_reference_preparation_status" CHECK ("library_reference_preparation"."status" IN ('reserved', 'verified', 'admitted', 'quarantined'))
);
--> statement-breakpoint
CREATE TABLE "library_release" (
	"id" uuid PRIMARY KEY NOT NULL,
	"library_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"root_id" uuid NOT NULL,
	"label" text NOT NULL,
	"eligibility" text NOT NULL,
	"epoch" integer NOT NULL,
	CONSTRAINT "library_release_library_id_ordinal" UNIQUE("library_id","ordinal"),
	CONSTRAINT "library_release_ordinal" CHECK ("library_release"."ordinal" >= 0 AND "library_release"."ordinal" <= $1),
	CONSTRAINT "library_release_eligibility" CHECK ("library_release"."eligibility" IN ('active', 'withdrawn')),
	CONSTRAINT "library_release_epoch" CHECK ("library_release"."epoch" >= 1 AND "library_release"."epoch" <= $1)
);
--> statement-breakpoint
CREATE TABLE "library_root" (
	"library_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"id" uuid NOT NULL,
	"digest" text NOT NULL,
	"format" text NOT NULL,
	"parent_ordinal" integer,
	"parent_id" uuid,
	"member_count" integer NOT NULL,
	"delta_metadata" jsonb NOT NULL,
	CONSTRAINT "library_root_pkey" PRIMARY KEY("library_id","ordinal"),
	CONSTRAINT "library_root_id" UNIQUE("id"),
	CONSTRAINT "library_root_library_id_ordinal_id" UNIQUE("library_id","ordinal","id"),
	CONSTRAINT "library_root_digest_hex" CHECK ("library_root"."digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_root_ordinal" CHECK ("library_root"."ordinal" >= 0 AND "library_root"."ordinal" <= $1),
	CONSTRAINT "library_root_member_count" CHECK ("library_root"."member_count" >= 0 AND "library_root"."member_count" <= $1),
	CONSTRAINT "library_root_parent_all_or_none" CHECK (("library_root"."parent_ordinal" IS NULL AND "library_root"."parent_id" IS NULL) OR ("library_root"."parent_ordinal" IS NOT NULL AND "library_root"."parent_id" IS NOT NULL)),
	CONSTRAINT "library_root_predecessor" CHECK (("library_root"."ordinal" = 0 AND "library_root"."parent_ordinal" IS NULL AND "library_root"."parent_id" IS NULL) OR ("library_root"."ordinal" > 0 AND "library_root"."parent_ordinal" IS NOT NULL AND "library_root"."parent_id" IS NOT NULL AND "library_root"."parent_ordinal" = "library_root"."ordinal" - 1))
);
--> statement-breakpoint
CREATE TABLE "library_scope" (
	"id" uuid PRIMARY KEY NOT NULL,
	"kind" text NOT NULL,
	"reservation_intent_id" uuid NOT NULL,
	"namespace_descriptor" text NOT NULL,
	"namespace_digest" text NOT NULL,
	"deployment_id" uuid NOT NULL,
	"bucket" text NOT NULL,
	CONSTRAINT "library_scope_namespace_digest" UNIQUE("namespace_digest"),
	CONSTRAINT "library_scope_reservation_intent_id" UNIQUE("reservation_intent_id"),
	CONSTRAINT "library_scope_id_namespace_digest" UNIQUE("id","namespace_digest"),
	CONSTRAINT "library_scope_deployment_id_bucket" UNIQUE("deployment_id","bucket"),
	CONSTRAINT "library_scope_kind" CHECK ("library_scope"."kind" IN ('story', 'reference')),
	CONSTRAINT "library_scope_namespace_digest_hex" CHECK ("library_scope"."namespace_digest" ~ '^[0-9a-f]{64}$')
);
--> statement-breakpoint
CREATE TABLE "library_seal" (
	"stage_id" uuid PRIMARY KEY NOT NULL,
	"id" uuid NOT NULL,
	"digest" text NOT NULL,
	"fence" integer NOT NULL,
	"body_ref_id" uuid NOT NULL,
	"body_digest" text NOT NULL,
	"selected_artifact_versions" jsonb NOT NULL,
	"captured_grant_tuples" jsonb NOT NULL,
	"evidence" jsonb NOT NULL,
	CONSTRAINT "library_seal_id" UNIQUE("id"),
	CONSTRAINT "library_seal_digest" UNIQUE("digest"),
	CONSTRAINT "library_seal_stage_id_id" UNIQUE("stage_id","id"),
	CONSTRAINT "library_seal_digest_hex" CHECK ("library_seal"."digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_seal_body_digest_hex" CHECK ("library_seal"."body_digest" ~ '^[0-9a-f]{64}$'),
	CONSTRAINT "library_seal_fence" CHECK ("library_seal"."fence" >= 0 AND "library_seal"."fence" <= $1)
);
--> statement-breakpoint
CREATE TABLE "library_stage" (
	"id" uuid PRIMARY KEY NOT NULL,
	"mission_id" uuid NOT NULL,
	"operation_id" uuid NOT NULL,
	"campaign_id" uuid NOT NULL,
	"owner_id" text NOT NULL,
	"story_library_id" uuid NOT NULL,
	"story_ordinal" integer NOT NULL,
	"story_root_id" uuid NOT NULL,
	"attachment_set_id" uuid NOT NULL,
	"story_scope_id" uuid NOT NULL,
	"captured_grant_tuples" jsonb NOT NULL,
	"fence" integer NOT NULL,
	"state" text NOT NULL,
	"pending_invocation_id" uuid,
	CONSTRAINT "library_stage_mission_id" UNIQUE("mission_id"),
	CONSTRAINT "library_stage_operation_id" UNIQUE("operation_id"),
	CONSTRAINT "library_stage_id_mission_id" UNIQUE("id","mission_id"),
	CONSTRAINT "library_stage_id_story_scope_id" UNIQUE("id","story_scope_id"),
	CONSTRAINT "library_stage_fence" CHECK ("library_stage"."fence" >= 0 AND "library_stage"."fence" <= $1),
	CONSTRAINT "library_stage_state" CHECK ("library_stage"."state" IN ('open', 'sealed', 'adopted', 'abandoned'))
);
--> statement-breakpoint
ALTER TABLE "library_active_artifact" ADD CONSTRAINT "library_active_artifact_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."library_stage"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_active_artifact" ADD CONSTRAINT "library_active_artifact_version_triple_fk" FOREIGN KEY ("stage_id","artifact_id","version_id") REFERENCES "public"."library_artifact_version"("stage_id","artifact_id","version_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_adoption" ADD CONSTRAINT "library_adoption_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."library_stage"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_adoption" ADD CONSTRAINT "library_adoption_preparation_stage_id_pair_fk" FOREIGN KEY ("stage_id","preparation_id") REFERENCES "public"."library_preparation"("stage_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_adoption" ADD CONSTRAINT "library_adoption_admitted_root_triple_fk" FOREIGN KEY ("admitted_library_id","admitted_ordinal","admitted_root_id") REFERENCES "public"."library_root"("library_id","ordinal","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_adoption" ADD CONSTRAINT "library_adoption_passage_member_version_fk" FOREIGN KEY ("passage_library_id","passage_slot_id","passage_member_version_id") REFERENCES "public"."library_member_version"("library_id","slot_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_artifact_version" ADD CONSTRAINT "library_artifact_version_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."library_stage"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_artifact_version" ADD CONSTRAINT "library_artifact_version_stage_scope_pair_fk" FOREIGN KEY ("stage_id","scope_id") REFERENCES "public"."library_stage"("id","story_scope_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_artifact_version" ADD CONSTRAINT "library_artifact_version_creating_invocation_fk" FOREIGN KEY ("stage_id","creating_invocation_id") REFERENCES "public"."library_mutation"("stage_id","invocation_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_artifact_version" ADD CONSTRAINT "library_artifact_version_base_root_triple_fk" FOREIGN KEY ("base_root_library_id","base_root_ordinal","base_root_id") REFERENCES "public"."library_root"("library_id","ordinal","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_artifact_version" ADD CONSTRAINT "library_artifact_version_target_base_version_fk" FOREIGN KEY ("target_base_library_id","target_base_slot_id","target_base_version_id") REFERENCES "public"."library_member_version"("library_id","slot_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_attachment" ADD CONSTRAINT "library_attachment_set_id_fk" FOREIGN KEY ("set_id") REFERENCES "public"."library_attachment_set"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_attachment" ADD CONSTRAINT "library_attachment_release_id_fk" FOREIGN KEY ("release_id") REFERENCES "public"."library_release"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_attachment_grant" ADD CONSTRAINT "library_attachment_grant_attachment_pair_fk" FOREIGN KEY ("set_id","attachment_id") REFERENCES "public"."library_attachment"("set_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_attachment_set" ADD CONSTRAINT "library_attachment_set_story_library_id_fk" FOREIGN KEY ("story_library_id") REFERENCES "public"."library_collection"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_budget_charge" ADD CONSTRAINT "library_budget_charge_budget_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."library_fixture_budget"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_collection" ADD CONSTRAINT "library_collection_scope_id_fk" FOREIGN KEY ("scope_id") REFERENCES "public"."library_scope"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_member_slot" ADD CONSTRAINT "library_member_slot_collection_scope_fk" FOREIGN KEY ("library_id","scope_id") REFERENCES "public"."library_collection"("id","scope_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_member_slot" ADD CONSTRAINT "library_member_slot_born_root_fk" FOREIGN KEY ("library_id","born_ordinal") REFERENCES "public"."library_root"("library_id","ordinal") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_member_version" ADD CONSTRAINT "library_member_version_slot_quadruple_fk" FOREIGN KEY ("library_id","slot_id","scope_id","document_id") REFERENCES "public"."library_member_slot"("library_id","id","scope_id","document_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_member_version" ADD CONSTRAINT "library_member_version_admitted_root_fk" FOREIGN KEY ("library_id","ordinal") REFERENCES "public"."library_root"("library_id","ordinal") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_mutation" ADD CONSTRAINT "library_mutation_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."library_stage"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_mutation" ADD CONSTRAINT "library_mutation_stage_scope_pair_fk" FOREIGN KEY ("stage_id","scope_id") REFERENCES "public"."library_stage"("id","story_scope_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_mutation" ADD CONSTRAINT "library_mutation_scope_digest_pair_fk" FOREIGN KEY ("scope_id","namespace_digest") REFERENCES "public"."library_scope"("id","namespace_digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_opening_preparation" ADD CONSTRAINT "library_opening_preparation_scope_digest_pair_fk" FOREIGN KEY ("scope_id","namespace_digest") REFERENCES "public"."library_scope"("id","namespace_digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_opening_preparation" ADD CONSTRAINT "library_opening_preparation_budget_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."library_fixture_budget"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_preparation" ADD CONSTRAINT "library_preparation_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."library_stage"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_preparation" ADD CONSTRAINT "library_preparation_seal_stage_id_pair_fk" FOREIGN KEY ("stage_id","seal_id") REFERENCES "public"."library_seal"("stage_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_preparation" ADD CONSTRAINT "library_preparation_scope_digest_pair_fk" FOREIGN KEY ("scope_id","namespace_digest") REFERENCES "public"."library_scope"("id","namespace_digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_reference_preparation" ADD CONSTRAINT "library_reference_preparation_scope_digest_pair_fk" FOREIGN KEY ("scope_id","namespace_digest") REFERENCES "public"."library_scope"("id","namespace_digest") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_reference_preparation" ADD CONSTRAINT "library_reference_preparation_collection_scope_pair_fk" FOREIGN KEY ("library_id","scope_id") REFERENCES "public"."library_collection"("id","scope_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_reference_preparation" ADD CONSTRAINT "library_reference_preparation_budget_id_fk" FOREIGN KEY ("budget_id") REFERENCES "public"."library_fixture_budget"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_reference_preparation" ADD CONSTRAINT "library_reference_preparation_parent_root_triple_fk" FOREIGN KEY ("parent_library_id","parent_ordinal","parent_root_id") REFERENCES "public"."library_root"("library_id","ordinal","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_release" ADD CONSTRAINT "library_release_root_triple_fk" FOREIGN KEY ("library_id","ordinal","root_id") REFERENCES "public"."library_root"("library_id","ordinal","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_root" ADD CONSTRAINT "library_root_library_id_fk" FOREIGN KEY ("library_id") REFERENCES "public"."library_collection"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_root" ADD CONSTRAINT "library_root_predecessor_fk" FOREIGN KEY ("library_id","parent_ordinal","parent_id") REFERENCES "public"."library_root"("library_id","ordinal","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_seal" ADD CONSTRAINT "library_seal_stage_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."library_stage"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_stage" ADD CONSTRAINT "library_stage_story_root_triple_fk" FOREIGN KEY ("story_library_id","story_ordinal","story_root_id") REFERENCES "public"."library_root"("library_id","ordinal","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_stage" ADD CONSTRAINT "library_stage_attachment_set_story_pair_fk" FOREIGN KEY ("attachment_set_id","story_library_id") REFERENCES "public"."library_attachment_set"("id","story_library_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "library_stage" ADD CONSTRAINT "library_stage_collection_scope_pair_fk" FOREIGN KEY ("story_library_id","story_scope_id") REFERENCES "public"."library_collection"("id","scope_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "library_active_artifact_stage_target_path" ON "library_active_artifact" USING btree ("stage_id","target_path") WHERE "library_active_artifact"."target_path" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "library_active_artifact_stage_target_slot_id" ON "library_active_artifact" USING btree ("stage_id","target_slot_id") WHERE "library_active_artifact"."target_slot_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "library_mutation_stage_pending" ON "library_mutation" USING btree ("stage_id") WHERE "library_mutation"."status" = 'pending';--> statement-breakpoint
CREATE UNIQUE INDEX "library_mutation_reserved_artifact_version_id" ON "library_mutation" USING btree ("reserved_artifact_version_id") WHERE "library_mutation"."reserved_artifact_version_id" IS NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "library_reference_preparation_unresolved_lane" ON "library_reference_preparation" USING btree ("library_id") WHERE "library_reference_preparation"."status" IN ('reserved', 'verified', 'quarantined');