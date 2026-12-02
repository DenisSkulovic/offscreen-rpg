// D04-E1-16.T03 deterministic barrier + actual COMMIT ambiguity controls (test-harness only; NOT RUN against a database).
// Source: CONSTRUCTION.md sections 6.2-6.3. Nothing here runs on import; pool interception is installed only by an
// explicit installPoolInterception() call inside a controlled child. No production fault switch, no process
// configuration, no network. Unit proof (faults.test.mjs) uses fakes only and never claims native behavior.
import { createRequire } from 'node:module';

export const FAULT_MODES = Object.freeze(['pause-before', 'pause-after', 'pause-before-and-after', 'rollback-after', 'commit-before-forward', 'commit-after-forward']);
export const SPEC_FIELDS = Object.freeze(['actionId', 'scenarioId', 'childId', 'action', 'txRole', 'point', 'occurrence', 'mode', 'scope']);
export const TX_ROLES = Object.freeze(['reserve', 'original-prep', 'opening-admit', 'decision', 'start', 'bind', 'mark', 'permission-write', 'mount-write', 'invocation-reserve', 'dispatch', 'settlement', 'close-undispatched', 'complete', 'ordinary-prepare', 'recovery-reserve', 'recovery-prepare', 'recovery-retire', 'recovery-admit', 'publish', 'recovery-publish', 'current-selector-initial', 'passage-read', 'current-selector-final', 'observer']);
export const SCOPE_KEYS = Object.freeze(['nonce', 'ownerId', 'clientKey', 'operationId', 'id', 'campaignId', 'openingOperationId', 'libraryId', 'rootId', 'grantId', 'manifestId', 'permitId', 'subjectId']);

export class FaultError extends Error {
  constructor(code, detail) {
    super(detail ? `${code}: ${detail}` : code);
    this.name = 'FaultError';
    this.code = code;
  }
}
const fail = (code, detail) => { throw new FaultError(code, detail); };

/* ------------------------------------------------------------------------------------------ signatures */
// Full SQL text + ordered parameter names, rendered offline with drizzle PgDialect (builder form identical to the
// joined writers; sample values only). Never normalized, never regex/substring matched.
const BASE_SIGS = ({
 "owner-lock": {
  "text": "select \"owner_id\", \"enabled\", \"epoch\", \"read_allowed\", \"write_allowed\" from \"campaign_authority_fixture\".\"fx_permission\" where \"campaign_authority_fixture\".\"fx_permission\".\"owner_id\" = $1 for update",
  "params": [
   "ownerId"
  ]
 },
 "mount-lock": {
  "text": "select \"owner_id\", \"grant_id\", \"attachment_id\", \"release_id\", \"catalogue_id\", \"catalogue_sha\", \"mounted_root_id\", \"mounted_root_sha\", \"release_epoch\", \"grant_epoch\", \"enabled\" from \"campaign_authority_fixture\".\"fx_mount\" where (\"campaign_authority_fixture\".\"fx_mount\".\"owner_id\" = $1 and \"campaign_authority_fixture\".\"fx_mount\".\"grant_id\" = $2) for update",
  "params": [
   "ownerId",
   "grantId"
  ]
 },
 "budget-lock": {
  "text": "select \"manifest_id\", \"openings\", \"operations\", \"charged_bytes\" from \"campaign_authority_fixture\".\"fx_budget\" where \"campaign_authority_fixture\".\"fx_budget\".\"manifest_id\" = $1 for update",
  "params": [
   "manifestId"
  ]
 },
 "reserve-budget": {
  "text": "update \"campaign_authority_fixture\".\"fx_budget\" set \"openings\" = $1, \"operations\" = $2, \"charged_bytes\" = $3 where (\"campaign_authority_fixture\".\"fx_budget\".\"manifest_id\" = $4 and \"campaign_authority_fixture\".\"fx_budget\".\"openings\" = $5 and \"campaign_authority_fixture\".\"fx_budget\".\"operations\" = $6 and \"campaign_authority_fixture\".\"fx_budget\".\"charged_bytes\" = $7) returning \"manifest_id\"",
  "params": [
   "openings",
   "operations",
   "chargedBytes",
   "manifestId",
   "openings",
   "operations",
   "chargedBytes"
  ]
 },
 "reserve-operation": {
  "text": "insert into \"narrative_operation\" (\"id\", \"owner_id\", \"client_key\", \"kind\", \"reserved_campaign_id\", \"campaign_id\", \"mission_id\", \"reserved_scene_id\", \"base_sequence\", \"base_scene_id\", \"base_offer_id\", \"selected_choice_id\", \"request_canonical\", \"request_sha\", \"setup_canonical\", \"setup_sha\", \"capture_canonical\", \"capture_sha\", \"permission_epoch\", \"phase\", \"obstruction\", \"reason\", \"version\", \"last_mark_canonical\", \"last_mark_sha\", \"result_canonical\", \"result_sha\", \"published_scene_id\", \"published_sequence\", \"created_at\", \"updated_at\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31)",
  "params": [
   "id",
   "ownerId",
   "clientKey",
   "kind",
   "reservedCampaignId",
   "campaignId",
   "missionId",
   "reservedSceneId",
   "baseSequence",
   "baseSceneId",
   "baseOfferId",
   "selectedChoiceId",
   "requestCanonical",
   "requestSha",
   "setupCanonical",
   "setupSha",
   "captureCanonical",
   "captureSha",
   "permissionEpoch",
   "phase",
   "obstruction",
   "reason",
   "version",
   "lastMarkCanonical",
   "lastMarkSha",
   "resultCanonical",
   "resultSha",
   "publishedSceneId",
   "publishedSequence",
   "createdAt",
   "updatedAt"
  ]
 },
 "admit-campaign": {
  "text": "insert into \"narrative_campaign\" (\"id\", \"owner_id\", \"opening_operation_id\", \"profile\", \"head_scene_id\", \"head_sequence\", \"active_operation_id\", \"view_version\", \"created_at\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
  "params": [
   "id",
   "ownerId",
   "openingOperationId",
   "profile",
   "headSceneId",
   "headSequence",
   "activeOperationId",
   "viewVersion",
   "createdAt"
  ]
 },
 "prep-opening": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_opening\" (\"operation_id\", \"owner_id\", \"setup_sha\", \"request_sha\", \"prep_id\", \"prep_canonical\", \"prep_sha\", \"genesis_root_id\", \"entries_canonical\", \"entries_sha\", \"rec1_permit_canonical\", \"rec1_permit_sha\", \"rec1_status\", \"rec1_retire_canonical\", \"rec1_retire_sha\", \"rec2_permit_canonical\", \"rec2_permit_sha\", \"rec2_status\", \"rec2_retire_canonical\", \"rec2_retire_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, default, default, default, default, default, default, default, default, default, default)",
  "params": [
   "operationId",
   "ownerId",
   "setupSha",
   "requestSha",
   "prepId",
   "prepCanonical",
   "prepSha",
   "genesisRootId",
   "entriesCanonical",
   "entriesSha"
  ]
 },
 "admit-root": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_root\" (\"library_id\", \"ordinal\", \"root_id\", \"root_digest\", \"parent_ordinal\", \"parent_root_id\", \"members_canonical\", \"members_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8) returning \"root_id\"",
  "params": [
   "libraryId",
   "ordinal",
   "rootId",
   "rootDigest",
   "parentOrdinal",
   "parentRootId",
   "membersCanonical",
   "membersSha"
  ]
 },
 "admit-stage": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_custody\" (\"operation_id\", \"owner_id\", \"stage_id\", \"stage_canonical\", \"stage_sha\", \"plan_id\", \"plan_canonical\", \"plan_sha\", \"stage_state\", \"fence\", \"effect_state\", \"start_id\", \"start_canonical\", \"start_sha\", \"bind_id\", \"bind_canonical\", \"bind_sha\", \"bind_disposition\", \"run_id\", \"invocation_id\", \"invocation_canonical\", \"invocation_sha\", \"dispatch_id\", \"dispatch_canonical\", \"dispatch_sha\", \"settlement_id\", \"settlement_canonical\", \"settlement_sha\", \"settlement_outcome\", \"terminal_event_id\", \"terminal_event_sha\", \"refused_id\", \"refused_canonical\", \"refused_sha\", \"body_id\", \"body_canonical\", \"body_sha\", \"seal_id\", \"seal_canonical\", \"seal_sha\", \"result_id\", \"result_canonical\", \"result_sha\", \"prepared_id\", \"prepared_canonical\", \"prepared_sha\", \"rec1_permit_canonical\", \"rec1_permit_sha\", \"rec1_status\", \"rec1_retire_canonical\", \"rec1_retire_sha\", \"rec2_permit_canonical\", \"rec2_permit_sha\", \"rec2_status\", \"rec2_retire_canonical\", \"rec2_retire_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default, default)",
  "params": [
   "operationId",
   "ownerId",
   "stageId",
   "stageCanonical",
   "stageSha",
   "planId",
   "planCanonical",
   "planSha",
   "stageState",
   "fence",
   "effectState"
  ]
 },
 "start": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"start_id\" = $1, \"start_canonical\" = $2, \"start_sha\" = $3 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $4 and \"campaign_authority_fixture\".\"fx_custody\".\"start_id\" IS NULL) returning \"operation_id\"",
  "params": [
   "startId",
   "startCanonical",
   "startSha",
   "operationId"
  ]
 },
 "bind": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"bind_id\" = $1, \"bind_canonical\" = $2, \"bind_sha\" = $3, \"bind_disposition\" = $4, \"run_id\" = $5 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $6 and \"campaign_authority_fixture\".\"fx_custody\".\"bind_id\" IS NULL) returning \"operation_id\"",
  "params": [
   "bindId",
   "bindCanonical",
   "bindSha",
   "bindDisposition",
   "runId",
   "operationId"
  ]
 },
 "invocation": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"effect_state\" = $1, \"invocation_id\" = $2, \"invocation_canonical\" = $3, \"invocation_sha\" = $4 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $5 and \"campaign_authority_fixture\".\"fx_custody\".\"effect_state\" = 'none' and \"campaign_authority_fixture\".\"fx_custody\".\"invocation_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"terminal_event_id\" IS NULL) returning \"operation_id\"",
  "params": [
   "?string",
   "invocationId",
   "invocationCanonical",
   "invocationSha",
   "operationId"
  ]
 },
 "dispatch": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"effect_state\" = $1, \"dispatch_id\" = $2, \"dispatch_canonical\" = $3, \"dispatch_sha\" = $4 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $5 and \"campaign_authority_fixture\".\"fx_custody\".\"effect_state\" = 'reserved' and \"campaign_authority_fixture\".\"fx_custody\".\"dispatch_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"settlement_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"terminal_event_id\" IS NULL) returning \"operation_id\"",
  "params": [
   "?string",
   "dispatchId",
   "dispatchCanonical",
   "dispatchSha",
   "operationId"
  ]
 },
 "settlement": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"fence\" = $1, \"effect_state\" = $2, \"settlement_id\" = $3, \"settlement_canonical\" = $4, \"settlement_sha\" = $5, \"settlement_outcome\" = $6 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $7 and \"campaign_authority_fixture\".\"fx_custody\".\"effect_state\" = 'dispatched' and \"campaign_authority_fixture\".\"fx_custody\".\"dispatch_id\" IS NOT NULL and \"campaign_authority_fixture\".\"fx_custody\".\"settlement_id\" IS NULL) returning \"operation_id\"",
  "params": [
   "?num",
   "?string",
   "settlementId",
   "settlementCanonical",
   "settlementSha",
   "?string",
   "operationId"
  ]
 },
 "undispatched": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"fence\" = $1, \"effect_state\" = $2, \"settlement_id\" = $3, \"settlement_canonical\" = $4, \"settlement_sha\" = $5, \"settlement_outcome\" = $6 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $7 and \"campaign_authority_fixture\".\"fx_custody\".\"effect_state\" = 'reserved' and \"campaign_authority_fixture\".\"fx_custody\".\"dispatch_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"settlement_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"terminal_event_id\" IS NOT NULL) returning \"operation_id\"",
  "params": [
   "?num",
   "?string",
   "settlementId",
   "settlementCanonical",
   "settlementSha",
   "?string",
   "operationId"
  ]
 },
 "complete-custody": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"stage_state\" = $1, \"body_id\" = $2, \"body_canonical\" = $3, \"body_sha\" = $4, \"seal_id\" = $5, \"seal_canonical\" = $6, \"seal_sha\" = $7, \"result_id\" = $8, \"result_canonical\" = $9, \"result_sha\" = $10 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $11 and \"campaign_authority_fixture\".\"fx_custody\".\"stage_id\" = $12 and \"campaign_authority_fixture\".\"fx_custody\".\"stage_state\" = 'open' and \"campaign_authority_fixture\".\"fx_custody\".\"body_id\" IS NULL AND \"campaign_authority_fixture\".\"fx_custody\".\"seal_id\" IS NULL AND \"campaign_authority_fixture\".\"fx_custody\".\"result_id\" IS NULL AND \"campaign_authority_fixture\".\"fx_custody\".\"prepared_id\" IS NULL AND \"campaign_authority_fixture\".\"fx_custody\".\"refused_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"terminal_event_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"effect_state\" IN ('none', 'settled')) returning \"operation_id\"",
  "params": [
   "?string",
   "bodyId",
   "bodyCanonical",
   "bodySha",
   "sealId",
   "sealCanonical",
   "sealSha",
   "resultId",
   "resultCanonical",
   "resultSha",
   "operationId",
   "stageId"
  ]
 },
 "publication-prepare": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"prepared_id\" = $1, \"prepared_canonical\" = $2, \"prepared_sha\" = $3 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $4 and \"campaign_authority_fixture\".\"fx_custody\".\"prepared_id\" IS NULL and \"campaign_authority_fixture\".\"fx_custody\".\"stage_state\" = 'sealed' and \"campaign_authority_fixture\".\"fx_custody\".\"result_id\" = $5) returning \"operation_id\"",
  "params": [
   "preparedId",
   "preparedCanonical",
   "preparedSha",
   "operationId",
   "resultId"
  ]
 },
 "adopt-revision": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_revision\" (\"library_id\", \"document_id\", \"revision_id\", \"generation\", \"version_id\", \"storage_scope_id\", \"slot_id\", \"origin\", \"role\", \"path\", \"tuple_canonical\", \"tuple_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning \"revision_id\"",
  "params": [
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha"
  ]
 },
 "adopt-root": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_root\" (\"library_id\", \"ordinal\", \"root_id\", \"root_digest\", \"parent_ordinal\", \"parent_root_id\", \"members_canonical\", \"members_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8) returning \"root_id\"",
  "params": [
   "libraryId",
   "ordinal",
   "rootId",
   "rootDigest",
   "parentOrdinal",
   "parentRootId",
   "membersCanonical",
   "membersSha"
  ]
 },
 "adopt-receipt": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_adoption\" (\"operation_id\", \"stage_id\", \"adoption_id\", \"result_id\", \"prepared_id\", \"library_id\", \"new_root_id\", \"document_id\", \"revision_id\", \"generation\", \"adoption_canonical\", \"adoption_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) returning \"operation_id\"",
  "params": [
   "operationId",
   "stageId",
   "adoptionId",
   "resultId",
   "preparedId",
   "libraryId",
   "newRootId",
   "documentId",
   "revisionId",
   "generation",
   "adoptionCanonical",
   "adoptionSha"
  ]
 },
 "adopt-stage": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"stage_state\" = $1 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $2 and \"campaign_authority_fixture\".\"fx_custody\".\"stage_state\" = 'sealed') returning \"operation_id\"",
  "params": [
   "?string",
   "operationId"
  ]
 },
 "publish-scene": {
  "text": "insert into \"narrative_scene\" (\"id\", \"campaign_id\", \"sequence\", \"operation_id\", \"parent_scene_id\", \"post_view_canonical\", \"post_view_sha\", \"passage_canonical\", \"passage_sha\", \"adoption_canonical\", \"adoption_sha\", \"offer_id\", \"offer_canonical\", \"offer_sha\", \"title\", \"created_at\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16) returning \"id\"",
  "params": [
   "id",
   "campaignId",
   "sequence",
   "operationId",
   "parentSceneId",
   "postViewCanonical",
   "postViewSha",
   "passageCanonical",
   "passageSha",
   "adoptionCanonical",
   "adoptionSha",
   "offerId",
   "offerCanonical",
   "offerSha",
   "title",
   "createdAt"
  ]
 },
 "mark-operation": {
  "text": "update \"narrative_operation\" set \"version\" = \"narrative_operation\".\"version\" + 1, \"last_mark_canonical\" = $1, \"last_mark_sha\" = $2, \"updated_at\" = $3 where (\"narrative_operation\".\"id\" = $4 and \"narrative_operation\".\"owner_id\" = $5 and \"narrative_operation\".\"version\" = $6 and \"narrative_operation\".\"phase\" = $7 and \"narrative_operation\".\"obstruction\" IS NOT DISTINCT FROM $8 and \"narrative_operation\".\"reason\" IS NOT DISTINCT FROM $9) returning \"id\"",
  "params": [
   "lastMarkCanonical",
   "lastMarkSha",
   "updatedAt",
   "id",
   "ownerId",
   "version",
   "phase",
   "obstruction",
   "reason"
  ]
 },
 "final-clock": {
  "text": "SELECT floor(extract(epoch from clock_timestamp())*1000)::bigint AS now_ms",
  "params": []
 }
});

/* Additional exact signatures rendered offline (drizzle PgDialect via a recording client for builders; verbatim joined raw-sql templates for raw statements).
   Variable statements are CLOSED variant tables (revision row count N=1..4 per opening-entry bound; permit purpose x generation 2x2; operation CAS patch shapes). */
const GEN = {
 "rev-1": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_revision\" (\"library_id\", \"document_id\", \"revision_id\", \"generation\", \"version_id\", \"storage_scope_id\", \"slot_id\", \"origin\", \"role\", \"path\", \"tuple_canonical\", \"tuple_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)",
  "params": [
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha"
  ]
 },
 "rev-2": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_revision\" (\"library_id\", \"document_id\", \"revision_id\", \"generation\", \"version_id\", \"storage_scope_id\", \"slot_id\", \"origin\", \"role\", \"path\", \"tuple_canonical\", \"tuple_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12), ($13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24)",
  "params": [
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha",
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha"
  ]
 },
 "rev-3": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_revision\" (\"library_id\", \"document_id\", \"revision_id\", \"generation\", \"version_id\", \"storage_scope_id\", \"slot_id\", \"origin\", \"role\", \"path\", \"tuple_canonical\", \"tuple_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12), ($13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24), ($25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36)",
  "params": [
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha",
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha",
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha"
  ]
 },
 "rev-4": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_revision\" (\"library_id\", \"document_id\", \"revision_id\", \"generation\", \"version_id\", \"storage_scope_id\", \"slot_id\", \"origin\", \"role\", \"path\", \"tuple_canonical\", \"tuple_sha\") values ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12), ($13, $14, $15, $16, $17, $18, $19, $20, $21, $22, $23, $24), ($25, $26, $27, $28, $29, $30, $31, $32, $33, $34, $35, $36), ($37, $38, $39, $40, $41, $42, $43, $44, $45, $46, $47, $48)",
  "params": [
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha",
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha",
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha",
   "libraryId",
   "documentId",
   "revisionId",
   "generation",
   "versionId",
   "storageScopeId",
   "slotId",
   "origin",
   "role",
   "path",
   "tupleCanonical",
   "tupleSha"
  ]
 },
 "admit-association": {
  "text": "UPDATE \"narrative_operation\" SET \"campaign_id\" = $1, \"capture_canonical\" = $2, \"capture_sha\" = $3, \"phase\" = 'admitted', \"obstruction\" = NULL, \"reason\" = NULL, \"version\" = \"version\" + 1, \"updated_at\" = $4 WHERE \"id\" = $5 AND \"owner_id\" = $6 AND \"version\" = $7 AND \"phase\" = 'opening-preparing' AND \"campaign_id\" IS NULL AND \"capture_sha\" IS NULL AND \"obstruction\" IS NOT DISTINCT FROM $8 RETURNING \"id\"",
  "params": [
   "campaignId",
   "captureCanonical",
   "captureSha",
   "updatedAt",
   "operationId",
   "ownerId",
   "version",
   "obstruction"
  ]
 },
 "admit-active": {
  "text": "UPDATE \"narrative_campaign\" SET \"active_operation_id\" = $1 WHERE \"id\" = $2 AND \"owner_id\" = $3 AND \"active_operation_id\" IS NULL AND \"view_version\" = 1 RETURNING \"id\"",
  "params": [
   "operationId",
   "campaignId",
   "ownerId"
  ]
 },
 "decision-active": {
  "text": "UPDATE \"narrative_campaign\" SET \"active_operation_id\" = $1, \"view_version\" = \"view_version\" + 1 WHERE \"id\" = $2 AND \"owner_id\" = $3 AND \"active_operation_id\" IS NULL AND \"view_version\" = $4 RETURNING \"id\"",
  "params": [
   "operationId",
   "campaignId",
   "ownerId",
   "viewVersion"
  ]
 },
 "fx-event-insert": {
  "text": "insert into \"campaign_authority_fixture\".\"fx_event\" (\"operation_id\", \"event_id\", \"event_ordinal\", \"event_kind\", \"event_canonical\", \"event_sha\") values ($1, $2, $3, $4, $5, $6) returning \"operation_id\", \"event_id\", \"event_ordinal\", \"event_kind\", \"event_canonical\", \"event_sha\"",
  "params": [
   "operationId",
   "eventId",
   "eventOrdinal",
   "eventKind",
   "eventCanonical",
   "eventSha"
  ]
 },
 "mark-custody": {
  "text": "update \"campaign_authority_fixture\".\"fx_custody\" set \"terminal_event_id\" = $1, \"terminal_event_sha\" = $2 where (\"campaign_authority_fixture\".\"fx_custody\".\"operation_id\" = $3 and \"campaign_authority_fixture\".\"fx_custody\".\"terminal_event_id\" IS NULL) returning \"operation_id\"",
  "params": [
   "terminalEventId",
   "terminalEventSha",
   "operationId"
  ]
 },
 "bump-view": {
  "text": "update \"narrative_campaign\" set \"view_version\" = view_version + 1 where \"narrative_campaign\".\"id\" = $1 returning \"id\", \"owner_id\", \"opening_operation_id\", \"profile\", \"head_scene_id\", \"head_sequence\", \"active_operation_id\", \"view_version\", \"created_at\"",
  "params": [
   "campaignId"
  ]
 },
 "cas-mark": {
  "text": "UPDATE \"narrative_operation\" SET \"phase\" = $1, \"obstruction\" = $2, \"reason\" = $3, \"version\" = \"version\" + 1, \"updated_at\" = $4, \"last_mark_canonical\" = $5, \"last_mark_sha\" = $6 WHERE \"id\" = $7 AND \"owner_id\" = $8 AND \"version\" = $9 AND \"phase\" = $10 AND \"obstruction\" IS NOT DISTINCT FROM $11 AND \"reason\" IS NOT DISTINCT FROM $12 RETURNING \"id\"",
  "params": [
   "phase",
   "obstruction",
   "reason",
   "updatedAt",
   "lastMarkCanonical",
   "lastMarkSha",
   "id",
   "ownerId",
   "version",
   "phase",
   "obstruction",
   "reason"
  ]
 },
 "cas-result": {
  "text": "UPDATE \"narrative_operation\" SET \"phase\" = $1, \"obstruction\" = $2, \"reason\" = $3, \"version\" = \"version\" + 1, \"updated_at\" = $4, \"last_mark_canonical\" = $5, \"last_mark_sha\" = $6, \"result_canonical\" = $7, \"result_sha\" = $8 WHERE \"id\" = $9 AND \"owner_id\" = $10 AND \"version\" = $11 AND \"phase\" = $12 AND \"obstruction\" IS NOT DISTINCT FROM $13 AND \"reason\" IS NOT DISTINCT FROM $14 AND \"capture_sha\" IS NOT DISTINCT FROM $15 RETURNING \"id\"",
  "params": [
   "phase",
   "obstruction",
   "reason",
   "updatedAt",
   "lastMarkCanonical",
   "lastMarkSha",
   "resultCanonical",
   "resultSha",
   "id",
   "ownerId",
   "version",
   "phase",
   "obstruction",
   "reason",
   "captureSha"
  ]
 },
 "cas-published": {
  "text": "UPDATE \"narrative_operation\" SET \"phase\" = $1, \"obstruction\" = $2, \"reason\" = $3, \"version\" = \"version\" + 1, \"updated_at\" = $4, \"published_scene_id\" = $5, \"published_sequence\" = $6 WHERE \"id\" = $7 AND \"owner_id\" = $8 AND \"version\" = $9 AND \"phase\" = $10 AND \"obstruction\" IS NOT DISTINCT FROM $11 AND \"reason\" IS NOT DISTINCT FROM $12 RETURNING \"id\"",
  "params": [
   "phase",
   "obstruction",
   "reason",
   "updatedAt",
   "publishedSceneId",
   "publishedSequence",
   "id",
   "ownerId",
   "version",
   "phase",
   "obstruction",
   "reason"
  ]
 },
 "publish-head": {
  "text": "UPDATE \"narrative_campaign\" SET \"head_scene_id\" = $1, \"head_sequence\" = $2, \"active_operation_id\" = $3, \"view_version\" = \"view_version\" + 1 WHERE \"id\" = $4 AND \"owner_id\" = $5 AND \"view_version\" = $6 AND \"head_sequence\" IS NOT DISTINCT FROM $7 AND \"active_operation_id\" IS NOT DISTINCT FROM $8 RETURNING \"id\"",
  "params": [
   "headSceneId",
   "headSequence",
   "activeOperationId",
   "campaignId",
   "ownerId",
   "viewVersion",
   "expectedHeadSequence",
   "expectedActiveOperationId"
  ]
 },
 "notice-insert": {
  "text": "insert into \"outbox\" (\"id\", \"topic\", \"operation_id\", \"available_at\", \"lease_id\", \"delivered_at\") values ($1, $2, $3, default, default, default) on conflict do nothing",
  "params": [
   "operationId",
   "topic",
   "operationId"
  ]
 },
 "notice-select": {
  "text": "select \"id\", \"topic\", \"operation_id\", \"available_at\", \"lease_id\", \"delivered_at\" from \"outbox\" where \"outbox\".\"id\" = $1",
  "params": [
   "operationId"
  ]
 },
 "permission-update": {
  "text": "update \"campaign_authority_fixture\".\"fx_permission\" set \"enabled\" = $1, \"epoch\" = $2, \"read_allowed\" = $3, \"write_allowed\" = $4 where \"campaign_authority_fixture\".\"fx_permission\".\"owner_id\" = $5",
  "params": [
   "enabled",
   "epoch",
   "readAllowed",
   "writeAllowed",
   "ownerId"
  ]
 },
 "permit-reserve-opening-admit-1": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_opening\" SET \"rec1_permit_canonical\" = $1, \"rec1_permit_sha\" = $2, \"rec1_status\" = 'reserved'\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec1_permit_canonical\" IS NULL AND \"rec2_permit_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "permitCanonical",
   "permitSha",
   "operationId",
   "ownerId"
  ]
 },
 "permit-consume-opening-admit-1": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_opening\" SET \"rec1_status\" = 'consumed'\n    WHERE \"operation_id\" = $1 AND \"owner_id\" = $2 AND \"rec1_status\" = 'reserved'\n    AND \"rec1_permit_sha\" = $3 AND \"rec1_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-retire-opening-admit-1": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_opening\" SET \"rec1_status\" = 'retired', \"rec1_retire_canonical\" = $1, \"rec1_retire_sha\" = $2\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec1_status\" = 'reserved'\n    AND \"rec1_permit_sha\" = $5 AND \"rec1_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "retireCanonical",
   "retireSha",
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-reserve-opening-admit-2": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_opening\" SET \"rec2_permit_canonical\" = $1, \"rec2_permit_sha\" = $2, \"rec2_status\" = 'reserved'\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec1_status\" = 'retired' AND \"rec1_retire_canonical\" IS NOT NULL AND \"rec2_permit_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "permitCanonical",
   "permitSha",
   "operationId",
   "ownerId"
  ]
 },
 "permit-consume-opening-admit-2": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_opening\" SET \"rec2_status\" = 'consumed'\n    WHERE \"operation_id\" = $1 AND \"owner_id\" = $2 AND \"rec2_status\" = 'reserved'\n    AND \"rec2_permit_sha\" = $3 AND \"rec2_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-retire-opening-admit-2": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_opening\" SET \"rec2_status\" = 'retired', \"rec2_retire_canonical\" = $1, \"rec2_retire_sha\" = $2\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec2_status\" = 'reserved'\n    AND \"rec2_permit_sha\" = $5 AND \"rec2_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "retireCanonical",
   "retireSha",
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-reserve-publication-1": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_custody\" SET \"rec1_permit_canonical\" = $1, \"rec1_permit_sha\" = $2, \"rec1_status\" = 'reserved'\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec1_permit_canonical\" IS NULL AND \"rec2_permit_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "permitCanonical",
   "permitSha",
   "operationId",
   "ownerId"
  ]
 },
 "permit-consume-publication-1": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_custody\" SET \"rec1_status\" = 'consumed'\n    WHERE \"operation_id\" = $1 AND \"owner_id\" = $2 AND \"rec1_status\" = 'reserved'\n    AND \"rec1_permit_sha\" = $3 AND \"rec1_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-retire-publication-1": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_custody\" SET \"rec1_status\" = 'retired', \"rec1_retire_canonical\" = $1, \"rec1_retire_sha\" = $2\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec1_status\" = 'reserved'\n    AND \"rec1_permit_sha\" = $5 AND \"rec1_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "retireCanonical",
   "retireSha",
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-reserve-publication-2": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_custody\" SET \"rec2_permit_canonical\" = $1, \"rec2_permit_sha\" = $2, \"rec2_status\" = 'reserved'\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec1_status\" = 'retired' AND \"rec1_retire_canonical\" IS NOT NULL AND \"rec2_permit_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "permitCanonical",
   "permitSha",
   "operationId",
   "ownerId"
  ]
 },
 "permit-consume-publication-2": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_custody\" SET \"rec2_status\" = 'consumed'\n    WHERE \"operation_id\" = $1 AND \"owner_id\" = $2 AND \"rec2_status\" = 'reserved'\n    AND \"rec2_permit_sha\" = $3 AND \"rec2_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "operationId",
   "ownerId",
   "permitSha"
  ]
 },
 "permit-retire-publication-2": {
  "text": "UPDATE \"campaign_authority_fixture\".\"fx_custody\" SET \"rec2_status\" = 'retired', \"rec2_retire_canonical\" = $1, \"rec2_retire_sha\" = $2\n    WHERE \"operation_id\" = $3 AND \"owner_id\" = $4 AND \"rec2_status\" = 'reserved'\n    AND \"rec2_permit_sha\" = $5 AND \"rec2_retire_canonical\" IS NULL RETURNING \"operation_id\"",
  "params": [
   "retireCanonical",
   "retireSha",
   "operationId",
   "ownerId",
   "permitSha"
  ]
 }
};

export const SIGS = Object.freeze(Object.fromEntries(Object.entries({ ...BASE_SIGS, ...GEN }).map(([k, v]) => [k, Object.freeze(v)])));
const WRITER_ROLES = ['reserve', 'original-prep', 'opening-admit', 'decision', 'start', 'bind', 'mark', 'permission-write', 'mount-write', 'invocation-reserve', 'dispatch', 'settlement', 'close-undispatched', 'complete', 'ordinary-prepare', 'recovery-reserve', 'recovery-prepare', 'recovery-retire', 'recovery-admit', 'publish', 'recovery-publish'];
const WRITE_MODES = ['pause-after', 'rollback-after'];
const W = (id, sig, roles, scope) => ({ id, sig, kind: 'write', roles, scope, modes: WRITE_MODES });
const WV = (id, sigs, roles, scope) => ({ id, sig: sigs[0], sigs, kind: 'write', roles, scope, modes: WRITE_MODES });
const PERMIT = (op) => ['opening-admit', 'publication'].flatMap((p) => [1, 2].map((g) => `permit-${op}-${p}-${g}`));
const CAS_MARK = ['mark-operation', 'cas-mark'];
export const POINT_TABLE = Object.freeze(Object.fromEntries([
  { id: 'owner-lock', sig: 'owner-lock', kind: 'lock', roles: WRITER_ROLES, scope: ['ownerId'], modes: ['pause-before', 'pause-after', 'pause-before-and-after'] },
  { id: 'mount-lock', sig: 'mount-lock', kind: 'lock', roles: WRITER_ROLES, scope: ['ownerId', 'grantId'], modes: ['pause-before', 'pause-after', 'pause-before-and-after'] },
  W('reserve-budget', 'reserve-budget', ['reserve', 'recovery-reserve'], ['manifestId']),
  W('reserve-operation', 'reserve-operation', ['reserve', 'recovery-reserve'], ['ownerId', 'clientKey']),
  W('prep-opening', 'prep-opening', ['original-prep'], ['ownerId', 'operationId']),
  W('admit-campaign', 'admit-campaign', ['opening-admit', 'recovery-admit'], ['ownerId', 'openingOperationId']),
  W('admit-root', 'admit-root', ['opening-admit', 'recovery-admit'], ['libraryId', 'rootId']),
  W('admit-stage', 'admit-stage', ['opening-admit', 'recovery-admit'], ['ownerId', 'operationId']),
  W('start', 'start', ['start'], ['operationId']),
  W('bind', 'bind', ['bind'], ['operationId']),
  WV('mark-operation', CAS_MARK, ['mark', 'bind'], ['id', 'ownerId']),
  WV('prep-genesis-revision', ['rev-1', 'rev-2', 'rev-3', 'rev-4'], ['original-prep'], ['libraryId']),
  W('admit-association', 'admit-association', ['opening-admit', 'recovery-admit'], ['ownerId', 'operationId']),
  W('admit-active', 'admit-active', ['opening-admit', 'recovery-admit'], ['ownerId', 'campaignId']),
  W('admit-notice', 'notice-insert', ['opening-admit', 'recovery-admit'], ['operationId']),
  W('decision-budget', 'reserve-budget', ['decision'], ['manifestId']),
  W('decision-operation', 'reserve-operation', ['decision'], ['ownerId', 'clientKey']),
  W('decision-stage', 'admit-stage', ['decision'], ['ownerId', 'operationId']),
  W('decision-active', 'decision-active', ['decision'], ['ownerId', 'campaignId']),
  W('decision-notice', 'notice-insert', ['decision'], ['operationId']),
  W('mark-event', 'fx-event-insert', ['mark', 'bind'], ['operationId']),
  W('mark-custody', 'mark-custody', ['mark'], ['operationId']),
  W('mark-view', 'bump-view', ['mark', 'bind'], ['campaignId']),
  W('permission-epoch', 'permission-update', ['permission-write'], ['ownerId']),
  W('complete-event', 'fx-event-insert', ['complete'], ['operationId']),
  WV('complete-operation', ['cas-result', ...CAS_MARK], ['complete'], ['id', 'ownerId']),
  W('complete-view', 'bump-view', ['complete'], ['campaignId']),
  WV('permit-reserve', PERMIT('reserve'), ['recovery-reserve'], ['operationId', 'ownerId']),
  WV('permit-consume', PERMIT('consume'), ['recovery-admit', 'recovery-publish'], ['operationId', 'ownerId']),
  WV('permit-retire', PERMIT('retire'), ['recovery-retire'], ['operationId', 'ownerId']),
  WV('publish-operation', ['cas-published'], ['publish', 'recovery-publish'], ['id', 'ownerId']),
  W('publish-head', 'publish-head', ['publish', 'recovery-publish'], ['campaignId', 'ownerId']),
  W('invocation', 'invocation', ['invocation-reserve'], ['operationId']),
  W('dispatch', 'dispatch', ['dispatch'], ['operationId']),
  W('settlement', 'settlement', ['settlement'], ['operationId']),
  W('undispatched', 'undispatched', ['close-undispatched'], ['operationId']),
  W('complete-custody', 'complete-custody', ['complete'], ['operationId']),
  W('publication-prepare', 'publication-prepare', ['ordinary-prepare', 'recovery-prepare'], ['operationId']),
  W('adopt-revision', 'adopt-revision', ['publish', 'recovery-publish'], ['libraryId']),
  W('adopt-root', 'adopt-root', ['publish', 'recovery-publish'], ['libraryId', 'rootId']),
  W('adopt-receipt', 'adopt-receipt', ['publish', 'recovery-publish'], ['operationId']),
  W('adopt-stage', 'adopt-stage', ['publish', 'recovery-publish'], ['operationId']),
  W('publish-scene', 'publish-scene', ['publish', 'recovery-publish'], ['operationId']),
  { id: 'initial-selector-commit', sig: null, text: 'COMMIT', kind: 'selector-commit', roles: ['current-selector-initial'], scope: [], modes: ['pause-after'] },
  { id: 'commit', sig: null, text: 'COMMIT', kind: 'commit', roles: WRITER_ROLES, scope: [], modes: ['commit-before-forward', 'commit-after-forward'] },
  { id: 'final-clock', sig: 'final-clock', kind: 'clock', roles: WRITER_ROLES, scope: [], modes: ['pause-after'] },
].map((p) => [p.id, Object.freeze(p)])));

export const UNMAPPED_POINTS = Object.freeze([
  ['mount-epoch', 'no joined writer exists: test/fixture/authority.ts states mount rows are never written (mutatePermission is the only fixture authority mutation, fx_mount only locked FOR UPDATE and seeded at seed.ts). Needed fixture change: add a mount-epoch mutation function in test/fixture/authority.ts (UPDATE fx_mount SET release_epoch/grant_epoch WHERE owner_id AND grant_id) and a driver route with txRole mount-write; not invented here.'],
].map((r) => Object.freeze({ id: r[0], reason: r[1] })));

const BEGIN_TEXTS = new Set(['BEGIN ISOLATION LEVEL READ COMMITTED', 'BEGIN ISOLATION LEVEL REPEATABLE READ', 'BEGIN ISOLATION LEVEL SERIALIZABLE', 'BEGIN ISOLATION LEVEL READ COMMITTED READ ONLY', 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', 'BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY']);
const CONFIG_KEYS = new Set(['text', 'values', 'rowMode', 'name', 'types']);

/* ------------------------------------------------------------------------------------------ closed IPC frames */
const isObj = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const exactKeys = (o, keys) => {
  const k = Object.keys(o);
  if (k.length !== keys.length || !keys.every((x) => Object.hasOwn(o, x))) fail('bad-frame', `fields ${k.join(',')}`);
};
const posInt = (v) => Number.isSafeInteger(v) && v > 0;
const nonNeg = (v) => Number.isSafeInteger(v) && v >= 0;
const str = (v) => typeof v === 'string' && v.length > 0;

export function validateSpec(spec) {
  if (!isObj(spec)) fail('bad-spec');
  exactKeys(spec, SPEC_FIELDS);
  for (const k of ['actionId', 'scenarioId', 'childId', 'action']) if (!str(spec[k])) fail('bad-spec', k);
  if (!TX_ROLES.includes(spec.txRole)) fail('bad-spec', 'txRole');
  const p = POINT_TABLE[spec.point];
  if (p === undefined) fail('bad-spec', 'point');
  if (!posInt(spec.occurrence)) fail('bad-spec', 'occurrence');
  if (!FAULT_MODES.includes(spec.mode)) fail('bad-spec', 'mode');
  if (!p.modes.includes(spec.mode)) fail('bad-mode', `${spec.mode} invalid for ${spec.point}`);
  if (!p.roles.includes(spec.txRole)) fail('bad-role', `${spec.txRole} invalid for ${spec.point}`);
  if (!isObj(spec.scope)) fail('bad-spec', 'scope');
  for (const [k, v] of Object.entries(spec.scope)) {
    if (!SCOPE_KEYS.includes(k)) fail('bad-scope', k);
    if (!str(v)) fail('bad-scope', k);
  }
  if (!str(spec.scope.nonce)) fail('bad-scope', 'nonce');
  for (const need of p.scope) if (!str(spec.scope[need])) fail('bad-scope', `missing ${need}`);
  return spec;
}

const PARENT = {
  arm: (f) => { exactKeys(f, ['type', 'actionId', 'seq', 'spec']); validateSpec(f.spec); if (f.spec.actionId !== f.actionId) fail('crossed-frame', 'arm actionId'); },
  release: (f) => { exactKeys(f, ['type', 'actionId', 'seq', 'barrierId']); if (!str(f.barrierId)) fail('bad-frame', 'barrierId'); },
};
const CHILD = {
  armed: (f) => exactKeys(f, ['type', 'actionId', 'seq']),
  hit: (f) => {
    exactKeys(f, ['type', 'actionId', 'seq', 'point', 'occurrence', 'barrierId', 'backendPid', 'txRole', 'stage', 'forwardCount', 'command', 'rowCount']);
    if (POINT_TABLE[f.point] === undefined || !posInt(f.occurrence) || !str(f.barrierId) || !posInt(f.backendPid) || !TX_ROLES.includes(f.txRole)) fail('bad-frame', 'hit');
    if (f.stage !== 'before' && f.stage !== 'after') fail('bad-frame', 'stage');
    if (!nonNeg(f.forwardCount) || !(f.command === null || str(f.command)) || !(f.rowCount === null || nonNeg(f.rowCount))) fail('bad-frame', 'hit counts');
  },
  finished: (f) => {
    exactKeys(f, ['type', 'actionId', 'seq', 'matched', 'forwarded', 'points', 'errorCategory', 'commits', 'rollbacks', 'releases', 'summary']);
    if (!nonNeg(f.matched) || !nonNeg(f.forwarded) || !Array.isArray(f.points) || !nonNeg(f.commits) || !nonNeg(f.rollbacks) || !Array.isArray(f.releases)) fail('bad-frame', 'finished');
    for (const p of f.points) { if (!isObj(p)) fail('bad-frame', 'points'); exactKeys(p, ['point', 'occurrence']); }
    if (!(f.errorCategory === null || str(f.errorCategory)) || !(f.summary === null || isObj(f.summary))) fail('bad-frame', 'finished');
  },
};

function validateFrame(table, frame) {
  if (!isObj(frame) || typeof frame.type !== 'string' || !Object.hasOwn(table, frame.type)) fail('unknown-frame', isObj(frame) ? String(frame.type) : typeof frame);
  if (!str(frame.actionId) || !posInt(frame.seq)) fail('bad-frame', 'actionId/seq');
  table[frame.type](frame);
  return frame;
}
export const validateParentFrame = (f) => validateFrame(PARENT, f);
export const validateChildFrame = (f) => validateFrame(CHILD, f);

/** Per (direction, actionId) strictly monotonic sequence starting at 1; duplicate/stale/skipped frames are refused. */
export function createSequenceGuard() {
  const last = new Map();
  return {
    accept(frame) {
      const prev = last.get(frame.actionId) ?? 0;
      if (frame.seq !== prev + 1) fail(frame.seq <= prev ? 'stale-frame' : 'skipped-frame', `${frame.actionId} seq ${frame.seq} after ${prev}`);
      last.set(frame.actionId, frame.seq);
    },
  };
}

/* ------------------------------------------------------------------------------------------ query matcher */
/** Parse a pg client.query argument list. Returns {text, values} or throws bad-shape. Callbacks/Query objects refused. */
export function parseQueryArgs(args) {
  if (args.length < 1 || args.length > 2) fail('bad-shape', 'arity');
  const [a, b] = args;
  if (typeof b === 'function' || typeof a === 'function') fail('bad-shape', 'callback');
  if (typeof a === 'string') {
    if (b !== undefined && !Array.isArray(b)) fail('bad-shape', 'values');
    return { text: a, values: b ?? [] };
  }
  if (!isObj(a) || Object.getPrototypeOf(a) !== Object.prototype) fail('bad-shape', 'query object');
  for (const k of Object.keys(a)) if (!CONFIG_KEYS.has(k)) fail('bad-shape', `config key ${k}`);
  if (typeof a.text !== 'string') fail('bad-shape', 'config text');
  if (a.name !== undefined) fail('bad-shape', 'named statement');
  if (a.rowMode !== undefined && a.rowMode !== 'array') fail('bad-shape', 'rowMode');
  if (a.types !== undefined && !isObj(a.types)) fail('bad-shape', 'types');
  if (a.values !== undefined && b !== undefined) {
    if (!Array.isArray(a.values) || !Array.isArray(b) || a.values.length !== b.length || a.values.some((v, i) => !Object.is(v, b[i]))) fail('bad-shape', 'ambiguous dual parameters');
  }
  const values = b ?? a.values ?? [];
  if (!Array.isArray(values)) fail('bad-shape', 'values');
  return { text: a.text, values };
}

/** Exact full-text signature + parameter count + scoped value positions. No normalization. */
export const sigListOf = (p) => (p.sigs !== undefined ? p.sigs : p.sig === null ? [] : [p.sig]);
const matchSig = (sig, p, parsed, scope) => {
  if (parsed.text !== sig.text || parsed.values.length !== sig.params.length) return false;
  for (const need of p.scope) {
    const positions = sig.params.flatMap((n, i) => (n === need ? [i] : []));
    if (positions.length === 0 || positions.some((i) => parsed.values[i] !== scope[need])) return false;
  }
  return true;
};
/** Exact full-text signature (any ONE entry of the point's closed variant table) + parameter count + scoped value positions. No normalization. */
export function matchPoint(pointId, parsed, scope) {
  const p = POINT_TABLE[pointId];
  if (p === undefined) return false;
  if (p.sig === null) return parsed.text === p.text && parsed.values.length === 0;
  return sigListOf(p).some((name) => matchSig(SIGS[name], p, parsed, scope));
}

/** Every point whose closed variant table contains this exact text/param count (aliases share one physical statement). */
export function classifyAll(parsed) {
  const ids = [];
  for (const id of Object.keys(POINT_TABLE)) {
    const p = POINT_TABLE[id];
    if (sigListOf(p).some((n) => SIGS[n].text === parsed.text && parsed.values.length === SIGS[n].params.length)) ids.push(id);
  }
  return ids;
}

export function classifyStatement(parsed) {
  const all = classifyAll(parsed);
  if (all.length > 0) return all[0];
  if (parsed.text === SIGS['notice-select'].text && parsed.values.length === 1) return 'other'; // outbox identity SELECT: read, never a write point
  if (BEGIN_TEXTS.has(parsed.text)) return 'begin';
  if (parsed.text === 'COMMIT') return 'commit';
  if (parsed.text === 'ROLLBACK') return 'rollback';
  if (/^\s*(insert|update|delete)\b/i.test(parsed.text)) return 'unclassified-write'; // detection only, never a match
  return 'other';
}

/** Expected ordered first statements (from BEGIN) per transaction role, checked against the OBSERVED sequence. */
export const ROLE_PREFIX = Object.freeze(Object.fromEntries(WRITER_ROLES.map((r) => [r, Object.freeze(['owner-lock'])])));

/* ------------------------------------------------------------------------------------------ controller */
export function installFaultController({ send, registration, expectedTarget }) {
  if (typeof send !== 'function' || !isObj(registration) || !isObj(expectedTarget)) fail('bad-install');
  for (const k of ['host', 'purpose', 'subject', 'generation', 'childId']) if (registration[k] === undefined || registration[k] === '') fail('bad-install', `registration.${k}`);
  if (!str(expectedTarget.nonce)) fail('bad-install', 'expectedTarget.nonce');
  const seq = new Map();
  const emit = (frame) => { const n = (seq.get(frame.actionId) ?? 0) + 1; seq.set(frame.actionId, n); send(validateChildFrame({ ...frame, seq: n })); };
  let st = null; // the one armed action
  let closed = false;
  const fresh = (spec) => ({
    spec, role: null, inTx: false, seen: 0, matched: 0, hits: [], barriers: new Map(), released: new Set(),
    forwardCount: 0, commits: 0, ackedCommits: 0, rollbacks: 0, confirmedRollbacks: 0, discards: [], faulted: false, afterFaultAcks: 0,
    unclassified: 0, errors: [], seqObs: [], points: [], roles: [], barrierSeq: 0, finished: false,
  });

  const barrier = (stage, pid, point, result) => {
    st.barrierSeq += 1;
    const barrierId = `${st.spec.actionId}:${st.barrierSeq}`;
    const waiter = new Promise((resolve) => st.barriers.set(barrierId, resolve));
    st.hits.push({ barrierId, stage });
    emit({ type: 'hit', actionId: st.spec.actionId, point, occurrence: st.spec.occurrence, barrierId, backendPid: pid, txRole: st.spec.txRole, stage, forwardCount: st.forwardCount, command: result?.command ?? null, rowCount: result?.rowCount ?? null });
    return waiter;
  };

  const ctrl = {
    arm(spec) {
      if (closed) fail('closed');
      validateSpec(spec);
      if (st !== null && !st.finished) fail('already-armed', 'only one armed point at a time');
      if (spec.childId !== registration.childId) fail('cross-child', 'spec childId is not this child');
      if (spec.scope.nonce !== expectedTarget.nonce) fail('wrong-target', 'manifest nonce mismatch');
      st = fresh(spec);
      emit({ type: 'armed', actionId: spec.actionId });
    },
    release(barrierId) {
      if (st === null) fail('unmatched-release', 'nothing armed');
      const resolve = st.barriers.get(barrierId);
      if (resolve === undefined) fail('unmatched-release', barrierId);
      if (st.released.has(barrierId)) fail('duplicate-release', barrierId);
      st.released.add(barrierId);
      resolve();
    },
    declareRole(role) {
      if (st === null || st.inTx) fail('bad-role-declaration');
      if (!TX_ROLES.includes(role)) fail('bad-role-declaration', role);
      st.role = role;
      st.roles.push(role);
    },
    noteRelease(arg) {
      if (st === null) return;
      st.discards.push(Boolean(arg));
    },
    /** Wraps one client.query(args); `forward()` performs the real call with the original receiver and arguments. */
    async onQuery(args, forward, backendPid) {
      if (st === null || st.finished) return forward();
      const spec = st.spec;
      let parsed = null;
      let kind = 'other';
      try { parsed = parseQueryArgs(args); kind = classifyStatement(parsed); } catch (e) { if (!(e instanceof FaultError)) throw e; kind = 'unparsed'; }
      if (kind === 'begin') { st.inTx = true; st.seqObs = []; return forward(); }
      if (st.inTx && st.role !== null && parsed !== null) {
        // Gap 3: declared role is cross-checked against the observed statement sequence.
        const all = classifyAll(parsed);
        if (all.length > 0 && !all.some((id) => POINT_TABLE[id].roles.includes(st.role))) st.errors.push('role-mismatch');
        const prefix = ROLE_PREFIX[st.role];
        if (prefix !== undefined && st.seqObs.length < prefix.length) {
          if (!all.includes(prefix[st.seqObs.length])) st.errors.push('role-sequence-mismatch');
          st.seqObs.push(kind);
        }
      }
      const runPlain = async () => {
        const out = await forward();
        if (kind === 'rollback') { st.rollbacks += 1; if (out?.command === 'ROLLBACK') st.confirmedRollbacks += 1; st.inTx = false; }
        if (kind === 'commit') { st.commits += 1; if (st.faulted) st.afterFaultAcks += 1; st.inTx = false; }
        if (kind === 'unclassified-write') st.unclassified += 1;
        return out;
      };
      if (kind === 'unclassified-write') st.errors.push('unclassified-write');
      const point = POINT_TABLE[spec.point];
      const candidate = parsed !== null && st.role === spec.txRole && st.inTx && !st.faulted && matchPoint(spec.point, parsed, spec.scope);
      if (!candidate) {
        if (parsed === null && st.role === spec.txRole && st.inTx) {
          // A controlled statement can never be reached through an ambiguous shape: record and refuse a write-looking call.
          st.errors.push('unparsed-statement');
        }
        return runPlain();
      }
      st.seen += 1;
      if (st.seen !== spec.occurrence) return runPlain();
      st.matched += 1;
      st.points.push({ point: spec.point, occurrence: spec.occurrence });
      const mode = spec.mode;
      if (mode === 'commit-before-forward') {
        st.faulted = true; st.commits += 0;
        throw new Error('connection terminated unexpectedly');
      }
      if (mode === 'pause-before' || mode === 'pause-before-and-after') await barrier('before', backendPid, spec.point, null);
      st.forwardCount += 1;
      const result = await forward();
      if (mode === 'commit-after-forward') {
        if (result?.command !== 'COMMIT') { st.errors.push('bad-commit-tag'); throw new FaultError('bad-result', 'COMMIT tag'); }
        st.faulted = true; st.commits += 1;
        throw new Error('connection terminated unexpectedly');
      }
      if (point.kind === 'lock' && result?.rowCount !== 1) { st.errors.push('bad-result'); throw new FaultError('bad-result', 'lock row count'); }
      if (point.kind === 'write' && !(result?.rowCount > 0)) { st.errors.push('bad-result'); throw new FaultError('bad-result', 'write row count'); }
      if (mode === 'rollback-after') {
        st.faulted = true;
        throw new Error('test-injected failure after write');
      }
      if (mode === 'pause-after' || mode === 'pause-before-and-after') await barrier('after', backendPid, spec.point, result);
      return result;
    },
    finish(actionId) {
      if (st === null || st.spec.actionId !== actionId) fail('crossed-frame', 'finish actionId');
      if (st.finished) fail('duplicate-finish');
      const spec = st.spec;
      const expectHits = spec.mode === 'pause-before-and-after' ? 2 : spec.mode.startsWith('pause') ? 1 : 0;
      const problems = [...st.errors];
      if (st.matched !== 1) problems.push(`matched ${st.matched}`);
      if (st.hits.length !== expectHits) problems.push(`hits ${st.hits.length} expected ${expectHits}`);
      for (const h of st.hits) if (!st.released.has(h.barrierId)) problems.push(`unreleased ${h.barrierId}`);
      if (spec.mode === 'commit-before-forward' && st.forwardCount !== 0) problems.push('forwarded COMMIT in before mode');
      if (spec.mode !== 'commit-before-forward' && st.forwardCount !== 1) problems.push(`forwardCount ${st.forwardCount}`);
      if (spec.mode === 'rollback-after') {
        if (st.confirmedRollbacks !== 1) problems.push('rollback not acknowledged');
        if (st.commits !== 0) problems.push('COMMIT forwarded after rollback fault');
      }
      if (spec.mode.startsWith('commit-') && st.afterFaultAcks > 0) problems.push('COMMIT acknowledged after ambiguity');
      if (spec.mode.startsWith('commit-') && st.discards.filter(Boolean).length !== 1) problems.push('release(true) discard missing');
      if (st.unclassified > 0) problems.push('unclassified write forwarded');
      st.finished = true;
      const record = { type: 'finished', actionId, matched: st.matched, forwarded: st.forwardCount, points: st.points.slice(), errorCategory: problems.length ? 'fault-mismatch' : null, commits: st.commits, rollbacks: st.rollbacks, releases: st.discards.slice(), summary: { hits: st.hits.length, problems } };
      emit(record);
      if (problems.length) fail('finish-mismatch', problems.join('; '));
      return record;
    },
    close() {
      closed = true;
      for (const [id, resolve] of st?.barriers ?? []) if (!st.released.has(id)) resolve();
    },
  };
  return ctrl;
}

/* ------------------------------------------------------------------------------------------ pool interception */
export function resolveRealPool() {
  const here = createRequire(import.meta.url);
  const pg = createRequire(here.resolve('@offscreen/db'))('pg');
  return pg.Pool;
}

/**
 * Patch Pool.prototype.connect for controlled pools only. Never called on import. `Pool` is injectable (tests use a
 * fake class); the default resolves the same pg package as @offscreen/db. restore() refuses while clients are open.
 */
export function installPoolInterception({ controller, Pool = resolveRealPool(), maxClients = 1 } = {}) {
  if (controller === undefined) fail('bad-install', 'controller');
  const original = Pool.prototype.connect;
  if (typeof original !== 'function') fail('bad-install', 'Pool.prototype.connect');
  const pools = new WeakSet();
  let open = 0;
  let restored = false;
  const patched = async function connect(...args) {
    if (args.length > 0) fail('bad-connect', 'callback/arguments overload on controlled pool');
    if (!pools.has(this)) fail('unregistered-pool');
    if (open >= maxClients) fail('too-many-clients');
    open += 1;
    let client;
    try {
      client = await Reflect.apply(original, this, []);
      const origQuery = client.query;
      const probe = await Reflect.apply(origQuery, client, ['SELECT pg_backend_pid()']);
      const pid = probe?.rows?.[0]?.pg_backend_pid;
      if (!posInt(pid)) fail('bad-backend-pid');
      let released = false;
      return new Proxy(client, {
        get(_t, prop) {
          const value = Reflect.get(client, prop, client);
          if (prop === 'query') return (...qa) => controller.onQuery(qa, () => Reflect.apply(origQuery, client, qa), pid);
          if (prop === 'release') {
            return (...ra) => {
              if (released) fail('double-release');
              released = true;
              open -= 1;
              controller.noteRelease(ra[0]);
              return Reflect.apply(value, client, ra);
            };
          }
          return typeof value === 'function' ? value.bind(client) : value;
        },
      });
    } catch (e) {
      if (client === undefined) open -= 1;
      throw e;
    }
  };
  Pool.prototype.connect = patched;
  return {
    registerPool(pool) { pools.add(pool); },
    openClients: () => open,
    restore() {
      if (restored) fail('already-restored');
      if (open !== 0) fail('clients-open', `${open} managed client(s) still open`);
      if (Pool.prototype.connect !== patched) fail('connect-replaced');
      Pool.prototype.connect = original;
      restored = true;
    },
  };
}
