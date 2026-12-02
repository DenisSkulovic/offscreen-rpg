-- TEST-ONLY fixture DDL (D04-E1-07.T01), paired with schema.ts (same ten relations, constraint names, column order).
-- Installed only by the guarded native runner into a disposable, exactly-targeted database.
-- Never part of migrations, the db-migrations registry, or any production install path.
-- All FKs to production relations (public."user", public.narrative_operation) are restrict/no cascade.
CREATE SCHEMA "campaign_authority_fixture";

CREATE TABLE "campaign_authority_fixture"."fx_permission" (
	"owner_id" text COLLATE "C" NOT NULL,
	"enabled" boolean NOT NULL,
	"epoch" integer NOT NULL,
	"read_allowed" boolean NOT NULL,
	"write_allowed" boolean NOT NULL,
	CONSTRAINT "fx_permission_pkey" PRIMARY KEY ("owner_id"),
	CONSTRAINT "fx_permission_owner_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_permission"."owner_id") BETWEEN 1 AND 256)),
	CONSTRAINT "fx_permission_epoch_ck" CHECK (("campaign_authority_fixture"."fx_permission"."epoch" BETWEEN 1 AND 2147483647)),
	CONSTRAINT "fx_permission_flags_ck" CHECK (((NOT "campaign_authority_fixture"."fx_permission"."read_allowed") OR "campaign_authority_fixture"."fx_permission"."enabled") AND ((NOT "campaign_authority_fixture"."fx_permission"."write_allowed") OR "campaign_authority_fixture"."fx_permission"."enabled"))
);

CREATE TABLE "campaign_authority_fixture"."fx_catalogue" (
	"owner_id" text COLLATE "C" NOT NULL,
	"catalogue_id" uuid NOT NULL,
	"seed_canonical" text COLLATE "C" NOT NULL,
	"seed_sha" text COLLATE "C" NOT NULL,
	"source_ref" text COLLATE "C" NOT NULL,
	"profile_ref" text COLLATE "C" NOT NULL,
	"policy_ref" text COLLATE "C" NOT NULL,
	"catalogue_sha" text COLLATE "C" NOT NULL,
	"mounted_root_id" uuid NOT NULL,
	"mounted_root_canonical" text COLLATE "C" NOT NULL,
	"mounted_root_sha" text COLLATE "C" NOT NULL,
	"revision_canonical" text COLLATE "C" NOT NULL,
	"revision_sha" text COLLATE "C" NOT NULL,
	"allowed_attachment_id" uuid NOT NULL,
	"allowed_release_id" uuid NOT NULL,
	"allowed_grant_id" uuid NOT NULL,
	CONSTRAINT "fx_catalogue_pk" PRIMARY KEY ("owner_id", "catalogue_id"),
	CONSTRAINT "fx_catalogue_binding_uq" UNIQUE ("owner_id", "catalogue_id", "catalogue_sha", "mounted_root_id", "mounted_root_sha", "allowed_attachment_id", "allowed_release_id", "allowed_grant_id"),
	CONSTRAINT "fx_catalogue_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_catalogue"."catalogue_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_catalogue"."catalogue_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_catalogue"."mounted_root_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_catalogue"."mounted_root_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_catalogue"."allowed_attachment_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_catalogue"."allowed_attachment_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_catalogue"."allowed_release_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_catalogue"."allowed_release_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_catalogue"."allowed_grant_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_catalogue"."allowed_grant_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_catalogue_sha_ck" CHECK (("campaign_authority_fixture"."fx_catalogue"."catalogue_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_catalogue_root_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_catalogue"."mounted_root_canonical") BETWEEN 1 AND 32768) AND ("campaign_authority_fixture"."fx_catalogue"."mounted_root_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_catalogue_seed_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_catalogue"."seed_canonical") BETWEEN 1 AND 65536) AND ("campaign_authority_fixture"."fx_catalogue"."seed_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_catalogue_revision_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_catalogue"."revision_canonical") BETWEEN 1 AND 65536) AND ("campaign_authority_fixture"."fx_catalogue"."revision_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_catalogue_refs_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_catalogue"."source_ref") BETWEEN 1 AND 256) AND (octet_length("campaign_authority_fixture"."fx_catalogue"."profile_ref") BETWEEN 1 AND 256) AND (octet_length("campaign_authority_fixture"."fx_catalogue"."policy_ref") BETWEEN 1 AND 256))
);

CREATE TABLE "campaign_authority_fixture"."fx_mount" (
	"owner_id" text COLLATE "C" NOT NULL,
	"grant_id" uuid NOT NULL,
	"attachment_id" uuid NOT NULL,
	"release_id" uuid NOT NULL,
	"catalogue_id" uuid NOT NULL,
	"catalogue_sha" text COLLATE "C" NOT NULL,
	"mounted_root_id" uuid NOT NULL,
	"mounted_root_sha" text COLLATE "C" NOT NULL,
	"release_epoch" integer NOT NULL,
	"grant_epoch" integer NOT NULL,
	"enabled" boolean NOT NULL,
	CONSTRAINT "fx_mount_pk" PRIMARY KEY ("owner_id", "grant_id"),
	CONSTRAINT "fx_mount_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_mount"."grant_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_mount"."grant_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_mount"."attachment_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_mount"."attachment_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_mount"."release_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_mount"."release_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_mount"."catalogue_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_mount"."catalogue_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_mount"."mounted_root_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_mount"."mounted_root_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_mount_sha_ck" CHECK (("campaign_authority_fixture"."fx_mount"."catalogue_sha" ~ '^[0-9a-f]{64}$') AND ("campaign_authority_fixture"."fx_mount"."mounted_root_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_mount_epoch_ck" CHECK (("campaign_authority_fixture"."fx_mount"."release_epoch" BETWEEN 1 AND 2147483647) AND ("campaign_authority_fixture"."fx_mount"."grant_epoch" BETWEEN 1 AND 2147483647))
);

CREATE TABLE "campaign_authority_fixture"."fx_budget" (
	"manifest_id" uuid NOT NULL,
	"openings" integer NOT NULL,
	"operations" integer NOT NULL,
	"charged_bytes" integer NOT NULL,
	CONSTRAINT "fx_budget_pkey" PRIMARY KEY ("manifest_id"),
	CONSTRAINT "fx_budget_manifest_ck" CHECK ((substr(("campaign_authority_fixture"."fx_budget"."manifest_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_budget"."manifest_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_budget_openings_ck" CHECK (("campaign_authority_fixture"."fx_budget"."openings" BETWEEN 0 AND 4)),
	CONSTRAINT "fx_budget_operations_ck" CHECK (("campaign_authority_fixture"."fx_budget"."operations" BETWEEN 0 AND 12)),
	CONSTRAINT "fx_budget_bytes_ck" CHECK (("campaign_authority_fixture"."fx_budget"."charged_bytes" BETWEEN 0 AND 33554432))
);

CREATE TABLE "campaign_authority_fixture"."fx_opening" (
	"operation_id" uuid NOT NULL,
	"owner_id" text COLLATE "C" NOT NULL,
	"setup_sha" text COLLATE "C" NOT NULL,
	"request_sha" text COLLATE "C" NOT NULL,
	"prep_id" uuid NOT NULL,
	"prep_canonical" text COLLATE "C" NOT NULL,
	"prep_sha" text COLLATE "C" NOT NULL,
	"genesis_root_id" uuid NOT NULL,
	"entries_canonical" text COLLATE "C" NOT NULL,
	"entries_sha" text COLLATE "C" NOT NULL,
	"rec1_permit_canonical" text COLLATE "C",
	"rec1_permit_sha" text COLLATE "C",
	"rec1_status" text COLLATE "C",
	"rec1_retire_canonical" text COLLATE "C",
	"rec1_retire_sha" text COLLATE "C",
	"rec2_permit_canonical" text COLLATE "C",
	"rec2_permit_sha" text COLLATE "C",
	"rec2_status" text COLLATE "C",
	"rec2_retire_canonical" text COLLATE "C",
	"rec2_retire_sha" text COLLATE "C",
	CONSTRAINT "fx_opening_pkey" PRIMARY KEY ("operation_id"),
	CONSTRAINT "fx_opening_prep_uq" UNIQUE ("prep_id"),
	CONSTRAINT "fx_opening_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_opening"."operation_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_opening"."operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_opening"."prep_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_opening"."prep_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_opening"."genesis_root_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_opening"."genesis_root_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_opening_owner_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_opening"."owner_id") BETWEEN 1 AND 256)),
	CONSTRAINT "fx_opening_sha_ck" CHECK (("campaign_authority_fixture"."fx_opening"."setup_sha" ~ '^[0-9a-f]{64}$') AND ("campaign_authority_fixture"."fx_opening"."request_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_opening_prep_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_opening"."prep_canonical") BETWEEN 1 AND 524288) AND ("campaign_authority_fixture"."fx_opening"."prep_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_opening_entries_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_opening"."entries_canonical") BETWEEN 1 AND 16384) AND ("campaign_authority_fixture"."fx_opening"."entries_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_opening_rec1_ck" CHECK ((("campaign_authority_fixture"."fx_opening"."rec1_permit_canonical" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec1_permit_sha" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec1_status" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec1_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec1_retire_sha" IS NULL) OR ("campaign_authority_fixture"."fx_opening"."rec1_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_opening"."rec1_permit_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_opening"."rec1_permit_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_opening"."rec1_permit_sha" ~ '^[0-9a-f]{64}$') AND "campaign_authority_fixture"."fx_opening"."rec1_status" IS NOT NULL AND ("campaign_authority_fixture"."fx_opening"."rec1_status" IN ('reserved', 'consumed', 'retired')) AND (("campaign_authority_fixture"."fx_opening"."rec1_status" = 'retired' AND "campaign_authority_fixture"."fx_opening"."rec1_retire_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_opening"."rec1_retire_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_opening"."rec1_retire_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_opening"."rec1_retire_sha" ~ '^[0-9a-f]{64}$')) OR ("campaign_authority_fixture"."fx_opening"."rec1_status" <> 'retired' AND "campaign_authority_fixture"."fx_opening"."rec1_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec1_retire_sha" IS NULL))))),
	CONSTRAINT "fx_opening_rec2_ck" CHECK ((("campaign_authority_fixture"."fx_opening"."rec2_permit_canonical" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec2_permit_sha" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec2_status" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec2_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec2_retire_sha" IS NULL) OR ("campaign_authority_fixture"."fx_opening"."rec2_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_opening"."rec2_permit_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_opening"."rec2_permit_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_opening"."rec2_permit_sha" ~ '^[0-9a-f]{64}$') AND "campaign_authority_fixture"."fx_opening"."rec2_status" IS NOT NULL AND ("campaign_authority_fixture"."fx_opening"."rec2_status" IN ('reserved', 'consumed', 'retired')) AND (("campaign_authority_fixture"."fx_opening"."rec2_status" = 'retired' AND "campaign_authority_fixture"."fx_opening"."rec2_retire_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_opening"."rec2_retire_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_opening"."rec2_retire_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_opening"."rec2_retire_sha" ~ '^[0-9a-f]{64}$')) OR ("campaign_authority_fixture"."fx_opening"."rec2_status" <> 'retired' AND "campaign_authority_fixture"."fx_opening"."rec2_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_opening"."rec2_retire_sha" IS NULL))))),
	CONSTRAINT "fx_opening_rec_order_ck" CHECK (("campaign_authority_fixture"."fx_opening"."rec2_permit_canonical" IS NULL) OR ("campaign_authority_fixture"."fx_opening"."rec2_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_opening"."rec1_status" IS NOT NULL AND "campaign_authority_fixture"."fx_opening"."rec1_status" = 'retired')),
	CONSTRAINT "fx_opening_row_ck" CHECK ((coalesce(octet_length("campaign_authority_fixture"."fx_opening"."owner_id"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."setup_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."request_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."prep_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."prep_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."entries_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."entries_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec1_permit_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec1_permit_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec1_status"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec1_retire_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec1_retire_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec2_permit_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec2_permit_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec2_status"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec2_retire_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_opening"."rec2_retire_sha"), 0)) <= 524288)
);

CREATE TABLE "campaign_authority_fixture"."fx_revision" (
	"library_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision_id" text COLLATE "C" NOT NULL,
	"generation" integer NOT NULL,
	"version_id" uuid NOT NULL,
	"storage_scope_id" uuid NOT NULL,
	"slot_id" uuid NOT NULL,
	"origin" text COLLATE "C" NOT NULL,
	"role" text COLLATE "C" NOT NULL,
	"path" text COLLATE "C" NOT NULL,
	"tuple_canonical" text COLLATE "C" NOT NULL,
	"tuple_sha" text COLLATE "C" NOT NULL,
	CONSTRAINT "fx_revision_pk" PRIMARY KEY ("library_id", "document_id", "revision_id", "generation"),
	CONSTRAINT "fx_revision_version_uq" UNIQUE ("library_id", "version_id"),
	CONSTRAINT "fx_revision_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_revision"."library_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_revision"."library_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_revision"."document_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_revision"."document_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_revision"."version_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_revision"."version_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_revision"."storage_scope_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_revision"."storage_scope_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_revision"."slot_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_revision"."slot_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_revision_digest_ck" CHECK (("campaign_authority_fixture"."fx_revision"."revision_id" ~ '^[0-9a-f]{64}$') AND ("campaign_authority_fixture"."fx_revision"."tuple_sha" ~ '^[0-9a-f]{64}$') AND "campaign_authority_fixture"."fx_revision"."revision_id" = "campaign_authority_fixture"."fx_revision"."tuple_sha"),
	CONSTRAINT "fx_revision_generation_ck" CHECK ("campaign_authority_fixture"."fx_revision"."generation" = 1),
	CONSTRAINT "fx_revision_origin_ck" CHECK (("campaign_authority_fixture"."fx_revision"."origin" IN ('genesis', 'publication'))),
	CONSTRAINT "fx_revision_role_ck" CHECK (("campaign_authority_fixture"."fx_revision"."role" IN ('settings', 'premise', 'start', 'map', 'passage', 'fact'))),
	CONSTRAINT "fx_revision_path_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_revision"."path") BETWEEN 1 AND 512)),
	CONSTRAINT "fx_revision_tuple_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_revision"."tuple_canonical") BETWEEN 1 AND 196608)),
	CONSTRAINT "fx_revision_row_ck" CHECK ((("campaign_authority_fixture"."fx_revision"."origin" = 'genesis' AND (coalesce(octet_length("campaign_authority_fixture"."fx_revision"."revision_id"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."version_id"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."role"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."path"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."tuple_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."tuple_sha"), 0)) <= 196608) OR ("campaign_authority_fixture"."fx_revision"."origin" = 'publication' AND (coalesce(octet_length("campaign_authority_fixture"."fx_revision"."revision_id"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."version_id"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."role"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."path"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."tuple_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_revision"."tuple_sha"), 0)) <= 131072)))
);

CREATE TABLE "campaign_authority_fixture"."fx_root" (
	"library_id" uuid NOT NULL,
	"ordinal" integer NOT NULL,
	"root_id" uuid NOT NULL,
	"root_digest" text COLLATE "C" NOT NULL,
	"parent_ordinal" integer,
	"parent_root_id" uuid,
	"members_canonical" text COLLATE "C" NOT NULL,
	"members_sha" text COLLATE "C" NOT NULL,
	CONSTRAINT "fx_root_pk" PRIMARY KEY ("library_id", "ordinal"),
	CONSTRAINT "fx_root_id_uq" UNIQUE ("library_id", "root_id"),
	CONSTRAINT "fx_root_ordinal_id_uq" UNIQUE ("library_id", "ordinal", "root_id"),
	CONSTRAINT "fx_root_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_root"."library_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_root"."library_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_root"."root_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_root"."root_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (("campaign_authority_fixture"."fx_root"."parent_root_id" IS NULL) OR ("campaign_authority_fixture"."fx_root"."parent_root_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_root"."parent_root_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_root"."parent_root_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))))),
	CONSTRAINT "fx_root_ordinal_ck" CHECK (("campaign_authority_fixture"."fx_root"."ordinal" BETWEEN 0 AND 2048)),
	CONSTRAINT "fx_root_digest_ck" CHECK (("campaign_authority_fixture"."fx_root"."root_digest" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_root_parent_ck" CHECK (("campaign_authority_fixture"."fx_root"."ordinal" = 0 AND "campaign_authority_fixture"."fx_root"."parent_root_id" IS NULL AND "campaign_authority_fixture"."fx_root"."parent_ordinal" IS NULL) OR ("campaign_authority_fixture"."fx_root"."ordinal" > 0 AND "campaign_authority_fixture"."fx_root"."parent_root_id" IS NOT NULL AND "campaign_authority_fixture"."fx_root"."parent_ordinal" IS NOT NULL AND "campaign_authority_fixture"."fx_root"."parent_ordinal" = "campaign_authority_fixture"."fx_root"."ordinal" - 1 AND "campaign_authority_fixture"."fx_root"."parent_root_id" <> "campaign_authority_fixture"."fx_root"."root_id")),
	CONSTRAINT "fx_root_member_count_ck" CHECK (CASE WHEN jsonb_typeof(("campaign_authority_fixture"."fx_root"."members_canonical")::jsonb) = 'array' THEN jsonb_array_length(("campaign_authority_fixture"."fx_root"."members_canonical")::jsonb) BETWEEN 1 AND 28 ELSE false END),
	CONSTRAINT "fx_root_members_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_root"."members_canonical") BETWEEN 1 AND 32768) AND ("campaign_authority_fixture"."fx_root"."members_sha" ~ '^[0-9a-f]{64}$'))
);

CREATE TABLE "campaign_authority_fixture"."fx_custody" (
	"operation_id" uuid NOT NULL,
	"owner_id" text COLLATE "C" NOT NULL,
	"stage_id" uuid NOT NULL,
	"stage_canonical" text COLLATE "C" NOT NULL,
	"stage_sha" text COLLATE "C" NOT NULL,
	"plan_id" uuid NOT NULL,
	"plan_canonical" text COLLATE "C" NOT NULL,
	"plan_sha" text COLLATE "C" NOT NULL,
	"stage_state" text COLLATE "C" NOT NULL,
	"fence" integer NOT NULL,
	"effect_state" text COLLATE "C" NOT NULL,
	"start_id" uuid,
	"start_canonical" text COLLATE "C",
	"start_sha" text COLLATE "C",
	"bind_id" uuid,
	"bind_canonical" text COLLATE "C",
	"bind_sha" text COLLATE "C",
	"bind_disposition" text COLLATE "C",
	"run_id" uuid,
	"invocation_id" uuid,
	"invocation_canonical" text COLLATE "C",
	"invocation_sha" text COLLATE "C",
	"dispatch_id" uuid,
	"dispatch_canonical" text COLLATE "C",
	"dispatch_sha" text COLLATE "C",
	"settlement_id" uuid,
	"settlement_canonical" text COLLATE "C",
	"settlement_sha" text COLLATE "C",
	"settlement_outcome" text COLLATE "C",
	"terminal_event_id" uuid,
	"terminal_event_sha" text COLLATE "C",
	"refused_id" uuid,
	"refused_canonical" text COLLATE "C",
	"refused_sha" text COLLATE "C",
	"body_id" uuid,
	"body_canonical" text COLLATE "C",
	"body_sha" text COLLATE "C",
	"seal_id" uuid,
	"seal_canonical" text COLLATE "C",
	"seal_sha" text COLLATE "C",
	"result_id" uuid,
	"result_canonical" text COLLATE "C",
	"result_sha" text COLLATE "C",
	"prepared_id" uuid,
	"prepared_canonical" text COLLATE "C",
	"prepared_sha" text COLLATE "C",
	"rec1_permit_canonical" text COLLATE "C",
	"rec1_permit_sha" text COLLATE "C",
	"rec1_status" text COLLATE "C",
	"rec1_retire_canonical" text COLLATE "C",
	"rec1_retire_sha" text COLLATE "C",
	"rec2_permit_canonical" text COLLATE "C",
	"rec2_permit_sha" text COLLATE "C",
	"rec2_status" text COLLATE "C",
	"rec2_retire_canonical" text COLLATE "C",
	"rec2_retire_sha" text COLLATE "C",
	CONSTRAINT "fx_custody_pkey" PRIMARY KEY ("operation_id"),
	CONSTRAINT "fx_custody_stage_uq" UNIQUE ("stage_id"),
	CONSTRAINT "fx_custody_result_prepared_uq" UNIQUE ("operation_id", "stage_id", "result_id", "prepared_id"),
	CONSTRAINT "fx_custody_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_custody"."operation_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_custody"."stage_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."stage_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_custody"."plan_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."plan_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (("campaign_authority_fixture"."fx_custody"."run_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."run_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."run_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."run_id")::text, 20, 1) IN ('8', '9', 'a', 'b')))) AND (("campaign_authority_fixture"."fx_custody"."terminal_event_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."terminal_event_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."terminal_event_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."terminal_event_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))))),
	CONSTRAINT "fx_custody_owner_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_custody"."owner_id") BETWEEN 1 AND 256)),
	CONSTRAINT "fx_custody_stage_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_custody"."stage_canonical") BETWEEN 1 AND 8192) AND ("campaign_authority_fixture"."fx_custody"."stage_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_custody_plan_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_custody"."plan_canonical") BETWEEN 1 AND 8192) AND ("campaign_authority_fixture"."fx_custody"."plan_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_custody_stage_state_ck" CHECK (("campaign_authority_fixture"."fx_custody"."stage_state" IN ('open', 'sealed', 'adopted'))),
	CONSTRAINT "fx_custody_fence_ck" CHECK (("campaign_authority_fixture"."fx_custody"."fence" BETWEEN 0 AND 1)),
	CONSTRAINT "fx_custody_effect_enum_ck" CHECK (("campaign_authority_fixture"."fx_custody"."effect_state" IN ('none', 'reserved', 'dispatched', 'settled', 'closed-undispatched'))),
	CONSTRAINT "fx_custody_start_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."start_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."start_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."start_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."start_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."start_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."start_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."start_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."start_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."start_canonical") BETWEEN 1 AND 2048) AND ("campaign_authority_fixture"."fx_custody"."start_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_bind_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."bind_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."bind_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."bind_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."bind_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."bind_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."bind_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."bind_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."bind_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."bind_canonical") BETWEEN 1 AND 2048) AND ("campaign_authority_fixture"."fx_custody"."bind_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_invocation_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."invocation_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."invocation_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."invocation_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."invocation_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."invocation_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."invocation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."invocation_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."invocation_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."invocation_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."invocation_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_dispatch_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."dispatch_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."dispatch_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."dispatch_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."dispatch_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."dispatch_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."dispatch_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."dispatch_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_settlement_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."settlement_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."settlement_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."settlement_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."settlement_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."settlement_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."settlement_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."settlement_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_refused_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."refused_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."refused_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."refused_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."refused_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."refused_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."refused_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."refused_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."refused_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."refused_canonical") BETWEEN 1 AND 65536) AND ("campaign_authority_fixture"."fx_custody"."refused_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_body_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."body_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."body_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."body_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."body_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."body_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."body_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."body_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."body_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."body_canonical") BETWEEN 1 AND 65536) AND ("campaign_authority_fixture"."fx_custody"."body_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_seal_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."seal_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."seal_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."seal_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."seal_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."seal_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."seal_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."seal_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."seal_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."seal_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."seal_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_result_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."result_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."result_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."result_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."result_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."result_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."result_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."result_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."result_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."result_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."result_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_prepared_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."prepared_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."prepared_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."prepared_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."prepared_id" IS NOT NULL AND (substr(("campaign_authority_fixture"."fx_custody"."prepared_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_custody"."prepared_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND "campaign_authority_fixture"."fx_custody"."prepared_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."prepared_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."prepared_canonical") BETWEEN 1 AND 8192) AND ("campaign_authority_fixture"."fx_custody"."prepared_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_terminal_pair_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."terminal_event_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."terminal_event_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."terminal_event_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."terminal_event_sha" IS NOT NULL)) AND (("campaign_authority_fixture"."fx_custody"."terminal_event_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."terminal_event_sha" IS NOT NULL AND ("campaign_authority_fixture"."fx_custody"."terminal_event_sha" ~ '^[0-9a-f]{64}$')))),
	CONSTRAINT "fx_custody_bind_disposition_ck" CHECK (("campaign_authority_fixture"."fx_custody"."bind_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."bind_disposition" IS NULL AND "campaign_authority_fixture"."fx_custody"."run_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."bind_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."start_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."bind_disposition" IS NOT NULL AND (("campaign_authority_fixture"."fx_custody"."bind_disposition" = 'bound' AND "campaign_authority_fixture"."fx_custody"."run_id" IS NOT NULL) OR ("campaign_authority_fixture"."fx_custody"."bind_disposition" = 'late' AND "campaign_authority_fixture"."fx_custody"."run_id" IS NULL)))),
	CONSTRAINT "fx_custody_effect_shape_ck" CHECK (("campaign_authority_fixture"."fx_custody"."effect_state" = 'none' AND "campaign_authority_fixture"."fx_custody"."invocation_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" IS NULL AND "campaign_authority_fixture"."fx_custody"."fence" = 0) OR ("campaign_authority_fixture"."fx_custody"."effect_state" = 'reserved' AND "campaign_authority_fixture"."fx_custody"."start_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."invocation_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" IS NULL AND "campaign_authority_fixture"."fx_custody"."fence" = 0) OR ("campaign_authority_fixture"."fx_custody"."effect_state" = 'dispatched' AND "campaign_authority_fixture"."fx_custody"."start_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."invocation_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" IS NULL AND "campaign_authority_fixture"."fx_custody"."fence" = 0) OR ("campaign_authority_fixture"."fx_custody"."effect_state" = 'settled' AND "campaign_authority_fixture"."fx_custody"."start_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."invocation_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" = 'observed' AND "campaign_authority_fixture"."fx_custody"."fence" = 1) OR ("campaign_authority_fixture"."fx_custody"."effect_state" = 'closed-undispatched' AND "campaign_authority_fixture"."fx_custody"."start_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."invocation_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."dispatch_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."settlement_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."settlement_outcome" = 'not-dispatched' AND "campaign_authority_fixture"."fx_custody"."fence" = 0 AND "campaign_authority_fixture"."fx_custody"."terminal_event_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."body_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."seal_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."result_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."prepared_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec1_permit_canonical" IS NULL)),
	CONSTRAINT "fx_custody_body_state_ck" CHECK (("campaign_authority_fixture"."fx_custody"."body_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."body_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."effect_state" IN ('none', 'settled'))),
	CONSTRAINT "fx_custody_chain_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."seal_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."seal_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."body_id" IS NOT NULL)) AND (("campaign_authority_fixture"."fx_custody"."result_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."result_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."seal_id" IS NOT NULL)) AND (("campaign_authority_fixture"."fx_custody"."prepared_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."prepared_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."result_id" IS NOT NULL)) AND (("campaign_authority_fixture"."fx_custody"."refused_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."refused_id" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."body_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."seal_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."result_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."prepared_id" IS NULL))),
	CONSTRAINT "fx_custody_stage_chain_ck" CHECK (("campaign_authority_fixture"."fx_custody"."stage_state" = 'open' AND "campaign_authority_fixture"."fx_custody"."seal_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."result_id" IS NULL AND "campaign_authority_fixture"."fx_custody"."prepared_id" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."stage_state" = 'sealed') OR ("campaign_authority_fixture"."fx_custody"."stage_state" = 'adopted' AND "campaign_authority_fixture"."fx_custody"."prepared_id" IS NOT NULL)),
	CONSTRAINT "fx_custody_rec1_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."rec1_permit_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec1_permit_sha" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec1_status" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec1_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec1_retire_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."rec1_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."rec1_permit_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."rec1_permit_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."rec1_permit_sha" ~ '^[0-9a-f]{64}$') AND "campaign_authority_fixture"."fx_custody"."rec1_status" IS NOT NULL AND ("campaign_authority_fixture"."fx_custody"."rec1_status" IN ('reserved', 'consumed', 'retired')) AND (("campaign_authority_fixture"."fx_custody"."rec1_status" = 'retired' AND "campaign_authority_fixture"."fx_custody"."rec1_retire_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."rec1_retire_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."rec1_retire_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."rec1_retire_sha" ~ '^[0-9a-f]{64}$')) OR ("campaign_authority_fixture"."fx_custody"."rec1_status" <> 'retired' AND "campaign_authority_fixture"."fx_custody"."rec1_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec1_retire_sha" IS NULL))))),
	CONSTRAINT "fx_custody_rec2_ck" CHECK ((("campaign_authority_fixture"."fx_custody"."rec2_permit_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec2_permit_sha" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec2_status" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec2_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec2_retire_sha" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."rec2_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."rec2_permit_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."rec2_permit_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."rec2_permit_sha" ~ '^[0-9a-f]{64}$') AND "campaign_authority_fixture"."fx_custody"."rec2_status" IS NOT NULL AND ("campaign_authority_fixture"."fx_custody"."rec2_status" IN ('reserved', 'consumed', 'retired')) AND (("campaign_authority_fixture"."fx_custody"."rec2_status" = 'retired' AND "campaign_authority_fixture"."fx_custody"."rec2_retire_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."rec2_retire_sha" IS NOT NULL AND (octet_length("campaign_authority_fixture"."fx_custody"."rec2_retire_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_custody"."rec2_retire_sha" ~ '^[0-9a-f]{64}$')) OR ("campaign_authority_fixture"."fx_custody"."rec2_status" <> 'retired' AND "campaign_authority_fixture"."fx_custody"."rec2_retire_canonical" IS NULL AND "campaign_authority_fixture"."fx_custody"."rec2_retire_sha" IS NULL))))),
	CONSTRAINT "fx_custody_rec_order_ck" CHECK (("campaign_authority_fixture"."fx_custody"."rec2_permit_canonical" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."rec2_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."rec1_status" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."rec1_status" = 'retired')),
	CONSTRAINT "fx_custody_rec_subject_ck" CHECK (("campaign_authority_fixture"."fx_custody"."rec1_permit_canonical" IS NULL) OR ("campaign_authority_fixture"."fx_custody"."rec1_permit_canonical" IS NOT NULL AND "campaign_authority_fixture"."fx_custody"."result_id" IS NOT NULL)),
	CONSTRAINT "fx_custody_row_ck" CHECK ((coalesce(octet_length("campaign_authority_fixture"."fx_custody"."owner_id"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."stage_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."stage_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."plan_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."plan_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."stage_state"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."effect_state"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."start_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."start_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."bind_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."bind_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."bind_disposition"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."invocation_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."invocation_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."dispatch_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."dispatch_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."settlement_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."settlement_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."settlement_outcome"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."terminal_event_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."refused_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."refused_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."body_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."body_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."seal_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."seal_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."result_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."result_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."prepared_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."prepared_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec1_permit_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec1_permit_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec1_status"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec1_retire_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec1_retire_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec2_permit_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec2_permit_sha"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec2_status"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec2_retire_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_custody"."rec2_retire_sha"), 0)) <= 196608)
);

CREATE TABLE "campaign_authority_fixture"."fx_adoption" (
	"operation_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"adoption_id" uuid NOT NULL,
	"result_id" uuid NOT NULL,
	"prepared_id" uuid NOT NULL,
	"library_id" uuid NOT NULL,
	"new_root_id" uuid NOT NULL,
	"document_id" uuid NOT NULL,
	"revision_id" text COLLATE "C" NOT NULL,
	"generation" integer NOT NULL,
	"adoption_canonical" text COLLATE "C" NOT NULL,
	"adoption_sha" text COLLATE "C" NOT NULL,
	CONSTRAINT "fx_adoption_pkey" PRIMARY KEY ("operation_id"),
	CONSTRAINT "fx_adoption_stage_uq" UNIQUE ("stage_id"),
	CONSTRAINT "fx_adoption_id_uq" UNIQUE ("adoption_id"),
	CONSTRAINT "fx_adoption_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_adoption"."operation_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."stage_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."stage_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."adoption_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."adoption_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."result_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."result_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."prepared_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."prepared_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."library_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."library_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."new_root_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."new_root_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_adoption"."document_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_adoption"."document_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_adoption_revision_ck" CHECK (("campaign_authority_fixture"."fx_adoption"."revision_id" ~ '^[0-9a-f]{64}$') AND "campaign_authority_fixture"."fx_adoption"."generation" = 1),
	CONSTRAINT "fx_adoption_tuple_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_adoption"."adoption_canonical") BETWEEN 1 AND 8192) AND ("campaign_authority_fixture"."fx_adoption"."adoption_sha" ~ '^[0-9a-f]{64}$'))
);

CREATE TABLE "campaign_authority_fixture"."fx_event" (
	"operation_id" uuid NOT NULL,
	"event_id" uuid NOT NULL,
	"event_ordinal" integer NOT NULL,
	"event_kind" text COLLATE "C" NOT NULL,
	"event_canonical" text COLLATE "C" NOT NULL,
	"event_sha" text COLLATE "C" NOT NULL,
	CONSTRAINT "fx_event_pk" PRIMARY KEY ("operation_id", "event_id"),
	CONSTRAINT "fx_event_ordinal_uq" UNIQUE ("operation_id", "event_ordinal"),
	CONSTRAINT "fx_event_sha_uq" UNIQUE ("operation_id", "event_id", "event_sha"),
	CONSTRAINT "fx_event_uuid_ck" CHECK ((substr(("campaign_authority_fixture"."fx_event"."operation_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_event"."operation_id")::text, 20, 1) IN ('8', '9', 'a', 'b')) AND (substr(("campaign_authority_fixture"."fx_event"."event_id")::text, 15, 1) = '4' AND substr(("campaign_authority_fixture"."fx_event"."event_id")::text, 20, 1) IN ('8', '9', 'a', 'b'))),
	CONSTRAINT "fx_event_ordinal_ck" CHECK (("campaign_authority_fixture"."fx_event"."event_ordinal" BETWEEN 1 AND 16)),
	CONSTRAINT "fx_event_kind_ck" CHECK (("campaign_authority_fixture"."fx_event"."event_kind" IN ('bound', 'completed', 'authority-revoked', 'capacity', 'deadline', 'preparation-unavailable', 'execution-unavailable', 'publication-unavailable', 'effect-unsettled', 'custody-conflict', 'observation-unavailable', 'terminal', 'terminal-reconciled', 'invalid-result', 'unsupported-input', 'authority-denied'))),
	CONSTRAINT "fx_event_canonical_ck" CHECK ((octet_length("campaign_authority_fixture"."fx_event"."event_canonical") BETWEEN 1 AND 4096) AND ("campaign_authority_fixture"."fx_event"."event_sha" ~ '^[0-9a-f]{64}$')),
	CONSTRAINT "fx_event_row_ck" CHECK ((coalesce(octet_length("campaign_authority_fixture"."fx_event"."event_kind"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_event"."event_canonical"), 0) + coalesce(octet_length("campaign_authority_fixture"."fx_event"."event_sha"), 0)) <= 4096)
);

-- Foreign keys added after all tables exist (cyclic custody/event/root references).
ALTER TABLE "campaign_authority_fixture"."fx_permission" ADD CONSTRAINT "fx_permission_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user" ("id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_catalogue" ADD CONSTRAINT "fx_catalogue_owner_fk" FOREIGN KEY ("owner_id") REFERENCES "campaign_authority_fixture"."fx_permission" ("owner_id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_mount" ADD CONSTRAINT "fx_mount_catalogue_fk" FOREIGN KEY ("owner_id", "catalogue_id", "catalogue_sha", "mounted_root_id", "mounted_root_sha", "attachment_id", "release_id", "grant_id") REFERENCES "campaign_authority_fixture"."fx_catalogue" ("owner_id", "catalogue_id", "catalogue_sha", "mounted_root_id", "mounted_root_sha", "allowed_attachment_id", "allowed_release_id", "allowed_grant_id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_opening" ADD CONSTRAINT "fx_opening_operation_fk" FOREIGN KEY ("owner_id", "operation_id") REFERENCES "public"."narrative_operation" ("owner_id", "id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_root" ADD CONSTRAINT "fx_root_parent_fk" FOREIGN KEY ("library_id", "parent_ordinal", "parent_root_id") REFERENCES "campaign_authority_fixture"."fx_root" ("library_id", "ordinal", "root_id") ON DELETE no action ON UPDATE no action;
ALTER TABLE "campaign_authority_fixture"."fx_custody" ADD CONSTRAINT "fx_custody_operation_fk" FOREIGN KEY ("owner_id", "operation_id") REFERENCES "public"."narrative_operation" ("owner_id", "id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_adoption" ADD CONSTRAINT "fx_adoption_custody_fk" FOREIGN KEY ("operation_id", "stage_id", "result_id", "prepared_id") REFERENCES "campaign_authority_fixture"."fx_custody" ("operation_id", "stage_id", "result_id", "prepared_id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_adoption" ADD CONSTRAINT "fx_adoption_root_fk" FOREIGN KEY ("library_id", "new_root_id") REFERENCES "campaign_authority_fixture"."fx_root" ("library_id", "root_id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_adoption" ADD CONSTRAINT "fx_adoption_revision_fk" FOREIGN KEY ("library_id", "document_id", "revision_id", "generation") REFERENCES "campaign_authority_fixture"."fx_revision" ("library_id", "document_id", "revision_id", "generation") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_event" ADD CONSTRAINT "fx_event_custody_fk" FOREIGN KEY ("operation_id") REFERENCES "campaign_authority_fixture"."fx_custody" ("operation_id") ON DELETE restrict ON UPDATE restrict;
ALTER TABLE "campaign_authority_fixture"."fx_custody" ADD CONSTRAINT "fx_custody_terminal_event_fk" FOREIGN KEY ("operation_id", "terminal_event_id", "terminal_event_sha") REFERENCES "campaign_authority_fixture"."fx_event" ("operation_id", "event_id", "event_sha") ON DELETE no action ON UPDATE no action;
