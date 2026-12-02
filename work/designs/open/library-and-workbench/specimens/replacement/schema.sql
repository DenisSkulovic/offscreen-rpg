-- Non-production specimen schema: not registered in the migration journal.
CREATE SCHEMA IF NOT EXISTS specimen_lib_wb_replacement;

CREATE TABLE specimen_lib_wb_replacement.workbench (
  id uuid PRIMARY KEY,
  owner_id text NOT NULL,
  campaign_id uuid NOT NULL,
  operation_id uuid NOT NULL UNIQUE,
  base_snapshot_id uuid NOT NULL,
  status text NOT NULL,
  edit_count integer NOT NULL,
  accepted_edit_bytes integer NOT NULL,
  CONSTRAINT workbench_status_ck CHECK (status IN ('open', 'closed')),
  CONSTRAINT workbench_edit_count_ck CHECK (edit_count >= 0 AND edit_count <= 32),
  CONSTRAINT workbench_accepted_edit_bytes_ck CHECK (
    accepted_edit_bytes >= 0 AND accepted_edit_bytes <= 1048576
  )
);

CREATE TABLE specimen_lib_wb_replacement.draft (
  workbench_id uuid NOT NULL REFERENCES specimen_lib_wb_replacement.workbench (id) ON DELETE CASCADE,
  document_id uuid NOT NULL,
  base_revision_id text NOT NULL,
  base_generation bigint NOT NULL,
  body bytea NOT NULL,
  version integer NOT NULL,
  PRIMARY KEY (workbench_id, document_id),
  CONSTRAINT draft_base_generation_ck CHECK (base_generation > 0),
  CONSTRAINT draft_version_ck CHECK (version > 0),
  CONSTRAINT draft_body_len_ck CHECK (
    octet_length(body) >= 1 AND octet_length(body) <= 32768
  )
);

CREATE TABLE specimen_lib_wb_replacement.edit_receipt (
  workbench_id uuid NOT NULL,
  request_id uuid NOT NULL,
  document_id uuid NOT NULL,
  expected_version integer NOT NULL,
  requested_body bytea NOT NULL,
  resulting_version integer NOT NULL,
  PRIMARY KEY (workbench_id, request_id),
  CONSTRAINT edit_receipt_versions_ck CHECK (
    expected_version > 0 AND resulting_version > 0
  ),
  CONSTRAINT edit_receipt_body_len_ck CHECK (
    octet_length(requested_body) >= 1 AND octet_length(requested_body) <= 32768
  ),
  CONSTRAINT edit_receipt_draft_fk FOREIGN KEY (workbench_id, document_id)
    REFERENCES specimen_lib_wb_replacement.draft (workbench_id, document_id)
);