-- D06 E1 fixture authority schema (test-only, NOT a registry migration).
-- Installed by the migration role in an exclusive disposable proof DB only.
-- No FK to production D04/D02/D03 tables; canonical D06 story_execution* tables are untouched.
-- Locally allocated ids are canonical lowercase UUIDv4; sha is lowercase hex text COLLATE "C".
-- active_operation_id/head_scene_id are semantic pointers under owner/campaign locks (no cyclic FK).

CREATE TABLE fixture_owner (
  owner_id text COLLATE "C" NOT NULL,
  enabled boolean NOT NULL,
  grant_epoch integer NOT NULL,
  CONSTRAINT fixture_owner_pk PRIMARY KEY (owner_id),
  CONSTRAINT fixture_owner_id_len_ck CHECK (octet_length(owner_id) BETWEEN 1 AND 128),
  CONSTRAINT fixture_owner_epoch_ck CHECK (grant_epoch BETWEEN 1 AND 2147483647)
);

CREATE TABLE fixture_campaign (
  campaign_id uuid NOT NULL,
  owner_id text COLLATE "C" NOT NULL,
  head_sequence integer NOT NULL,
  head_scene_id uuid,
  view_id uuid NOT NULL,
  active_operation_id uuid,
  CONSTRAINT fixture_campaign_pk PRIMARY KEY (campaign_id),
  CONSTRAINT fixture_campaign_owner_fk FOREIGN KEY (owner_id) REFERENCES fixture_owner (owner_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT fixture_campaign_campaign_id_v4_ck CHECK (campaign_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_campaign_head_scene_id_v4_ck CHECK (head_scene_id IS NULL OR head_scene_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_campaign_view_id_v4_ck CHECK (view_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_campaign_active_operation_id_v4_ck CHECK (active_operation_id IS NULL OR active_operation_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_campaign_head_seq_ck CHECK (head_sequence BETWEEN 0 AND 1000),
  CONSTRAINT fixture_campaign_head_scene_ck CHECK ((head_sequence = 0) = (head_scene_id IS NULL))
);

CREATE TABLE fixture_operation (
  operation_id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  mission_id uuid NOT NULL,
  scene_id uuid NOT NULL,
  capture_bytes bytea NOT NULL,
  capture_sha text COLLATE "C" NOT NULL,
  base_sequence integer NOT NULL,
  phase text COLLATE "C" NOT NULL,
  version integer NOT NULL,
  status_evidence_bytes bytea,
  status_evidence_sha text COLLATE "C",
  result_sha text COLLATE "C",
  publication_bytes bytea,
  CONSTRAINT fixture_operation_pk PRIMARY KEY (operation_id),
  CONSTRAINT fixture_operation_campaign_fk FOREIGN KEY (campaign_id) REFERENCES fixture_campaign (campaign_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT fixture_operation_mission_uq UNIQUE (mission_id),
  CONSTRAINT fixture_operation_scene_uq UNIQUE (scene_id),
  CONSTRAINT fixture_operation_campaign_base_uq UNIQUE (campaign_id, base_sequence),
  CONSTRAINT fixture_operation_operation_id_v4_ck CHECK (operation_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_operation_mission_id_v4_ck CHECK (mission_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_operation_scene_id_v4_ck CHECK (scene_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_operation_capture_bytes_ck CHECK (octet_length(capture_bytes) BETWEEN 1 AND 8192),
  CONSTRAINT fixture_operation_capture_sha_ck CHECK (capture_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_operation_base_seq_ck CHECK (base_sequence BETWEEN 0 AND 1000),
  CONSTRAINT fixture_operation_phase_ck CHECK (phase IN ('admitted','running','held','uncertain','published','rejected')),
  CONSTRAINT fixture_operation_version_ck CHECK (version BETWEEN 1 AND 2147483647),
  CONSTRAINT fixture_operation_evidence_bytes_ck CHECK (status_evidence_bytes IS NULL OR octet_length(status_evidence_bytes) BETWEEN 1 AND 1024),
  CONSTRAINT fixture_operation_status_evidence_sha_ck CHECK (status_evidence_sha IS NULL OR status_evidence_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_operation_evidence_pair_ck CHECK ((status_evidence_bytes IS NULL) = (status_evidence_sha IS NULL)),
  CONSTRAINT fixture_operation_evidence_phase_ck CHECK ((status_evidence_bytes IS NULL) = (phase = 'admitted')),
  CONSTRAINT fixture_operation_result_sha_ck CHECK (result_sha IS NULL OR result_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_operation_publication_bytes_ck CHECK (publication_bytes IS NULL OR octet_length(publication_bytes) BETWEEN 1 AND 512),
  CONSTRAINT fixture_operation_publication_pair_ck CHECK ((result_sha IS NOT NULL AND publication_bytes IS NOT NULL) = (phase = 'published') AND (result_sha IS NULL) = (publication_bytes IS NULL))
);

CREATE TABLE fixture_effect (
  owner_receipt_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  invocation_id uuid NOT NULL,
  ordinal integer NOT NULL,
  request_sha text COLLATE "C" NOT NULL,
  value_bytes bytea,
  value_sha text COLLATE "C",
  state text COLLATE "C" NOT NULL,
  CONSTRAINT fixture_effect_pk PRIMARY KEY (owner_receipt_id),
  CONSTRAINT fixture_effect_operation_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation (operation_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT fixture_effect_invocation_uq UNIQUE (invocation_id),
  CONSTRAINT fixture_effect_operation_ordinal_uq UNIQUE (operation_id, ordinal),
  CONSTRAINT fixture_effect_owner_receipt_id_v4_ck CHECK (owner_receipt_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_effect_invocation_id_v4_ck CHECK (invocation_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_effect_ordinal_ck CHECK (ordinal IN (1, 2)),
  CONSTRAINT fixture_effect_request_sha_ck CHECK (request_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_effect_state_ck CHECK (state IN ('reserved','settled')),
  CONSTRAINT fixture_effect_value_bytes_ck CHECK (value_bytes IS NULL OR octet_length(value_bytes) BETWEEN 1 AND 4096),
  CONSTRAINT fixture_effect_value_sha_ck CHECK (value_sha IS NULL OR value_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_effect_value_pair_ck CHECK ((value_bytes IS NOT NULL AND value_sha IS NOT NULL) = (state = 'settled') AND (value_bytes IS NULL) = (value_sha IS NULL))
);

CREATE TABLE fixture_stage (
  operation_id uuid NOT NULL,
  stage_id uuid NOT NULL,
  fence integer NOT NULL,
  sealed_body_sha text COLLATE "C",
  seal_bytes bytea,
  seal_sha text COLLATE "C",
  CONSTRAINT fixture_stage_pk PRIMARY KEY (operation_id),
  CONSTRAINT fixture_stage_operation_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation (operation_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT fixture_stage_stage_id_uq UNIQUE (stage_id),
  CONSTRAINT fixture_stage_stage_id_v4_ck CHECK (stage_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_stage_fence_ck CHECK (fence BETWEEN 0 AND 1),
  CONSTRAINT fixture_stage_sealed_body_sha_ck CHECK (sealed_body_sha IS NULL OR sealed_body_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_stage_seal_sha_ck CHECK (seal_sha IS NULL OR seal_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_stage_seal_bytes_ck CHECK (seal_bytes IS NULL OR octet_length(seal_bytes) BETWEEN 1 AND 2048),
  CONSTRAINT fixture_stage_seal_triple_ck CHECK ((sealed_body_sha IS NULL AND seal_bytes IS NULL AND seal_sha IS NULL) OR (sealed_body_sha IS NOT NULL AND seal_bytes IS NOT NULL AND seal_sha IS NOT NULL AND fence = 1))
);

CREATE TABLE fixture_scene (
  scene_id uuid NOT NULL,
  campaign_id uuid NOT NULL,
  operation_id uuid NOT NULL,
  sequence integer NOT NULL,
  result_sha text COLLATE "C" NOT NULL,
  choice_key text COLLATE "C" NOT NULL,
  choice_label text COLLATE "C" NOT NULL,
  CONSTRAINT fixture_scene_pk PRIMARY KEY (scene_id),
  CONSTRAINT fixture_scene_campaign_fk FOREIGN KEY (campaign_id) REFERENCES fixture_campaign (campaign_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT fixture_scene_operation_fk FOREIGN KEY (operation_id) REFERENCES fixture_operation (operation_id) ON DELETE NO ACTION ON UPDATE NO ACTION,
  CONSTRAINT fixture_scene_operation_uq UNIQUE (operation_id),
  CONSTRAINT fixture_scene_campaign_sequence_uq UNIQUE (campaign_id, sequence),
  CONSTRAINT fixture_scene_scene_id_v4_ck CHECK (scene_id::text ~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'),
  CONSTRAINT fixture_scene_sequence_ck CHECK (sequence BETWEEN 1 AND 1001),
  CONSTRAINT fixture_scene_result_sha_ck CHECK (result_sha ~ '^[0-9a-f]{64}$'),
  CONSTRAINT fixture_scene_choice_key_ck CHECK (choice_key = 'continue.v1'),
  CONSTRAINT fixture_scene_choice_label_ck CHECK (octet_length(choice_label) BETWEEN 1 AND 128)
);
