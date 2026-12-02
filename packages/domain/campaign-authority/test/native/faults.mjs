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
export const SIGS = Object.freeze(Object.fromEntries(Object.entries({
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
}).map(([k,v])=>[k,Object.freeze(v)])));

const WRITER_ROLES = ['reserve', 'original-prep', 'opening-admit', 'decision', 'start', 'bind', 'mark', 'permission-write', 'mount-write', 'invocation-reserve', 'dispatch', 'settlement', 'close-undispatched', 'complete', 'ordinary-prepare', 'recovery-reserve', 'recovery-prepare', 'recovery-retire', 'recovery-admit', 'publish', 'recovery-publish'];
const WRITE_MODES = ['pause-after', 'rollback-after'];
const W = (id, sig, roles, scope) => ({ id, sig, kind: 'write', roles, scope, modes: WRITE_MODES });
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
  W('mark-operation', 'mark-operation', ['mark'], ['id', 'ownerId']),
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
  ['prep-genesis-revision', 'multi-row batch insert into fx_revision: text and parameter count depend on revision row count N from the opening plan; no fixed signature derivable offline'],
  ['admit-association', 'raw sql UPDATE narrative_operation (opening-driver.ts ~299) not rendered in this pass; derivable, not derived'],
  ['admit-active', 'raw sql UPDATE narrative_campaign active (opening-driver.ts ~315) not rendered in this pass; derivable, not derived'],
  ['admit-notice', 'outbox enqueue lives in @offscreen/outbox; physical statement not inspected'],
  ['decision-budget', 'decision.ts writers (budget charge reuse) not derived'],
  ['decision-operation', 'decision.ts narrative_operation insert (~234) not derived'],
  ['decision-stage', 'decision stage custody write not located/derived'],
  ['decision-active', 'decision.ts raw sql active UPDATE (~239) not derived'],
  ['decision-notice', 'outbox enqueue not inspected'],
  ['mark-event', 'evidence.ts fx_event insert (~326) takes a dynamic values object; keys not fixed/derived'],
  ['mark-custody', 'evidence.ts terminal custody UPDATE (~350) not rendered in this pass; derivable, not derived'],
  ['mark-view', 'composition.ts narrative_campaign viewVersion UPDATE (~212) not rendered; derivable, not derived'],
  ['permission-epoch', 'authority.ts mutatePermission set({...change, epoch}): set keys vary with PermissionChange; fixed signature not derived'],
  ['mount-epoch', 'no joined writer for fx_mount epoch located (authority.ts states mount rows are never written)'],
  ['complete-event', 'result-ready fx_event mark writer not located/derived'],
  ['complete-operation', 'narrative_operation result/mark writer not derived; same-statement alias with mark-operation unproven'],
  ['complete-view', 'narrative_campaign viewVersion writer not derived'],
  ['permit-reserve', 'recovery.ts fixture UPDATE targets a per-purpose/generation dynamic table and column set (tableOf/gcol); per-variant signatures not derived'],
  ['permit-retire', 'same dynamic table/column construction as permit-reserve; not derived'],
  ['permit-consume', 'same dynamic table/column construction as permit-reserve; not derived'],
  ['publish-operation', 'narrative_operation published-receipt writer not derived'],
  ['publish-head', 'narrative_campaign head/active-clear/version writer not derived'],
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
export function matchPoint(pointId, parsed, scope) {
  const p = POINT_TABLE[pointId];
  if (p === undefined) return false;
  if (p.sig === null) return parsed.text === p.text && parsed.values.length === 0;
  const sig = SIGS[p.sig];
  if (parsed.text !== sig.text || parsed.values.length !== sig.params.length) return false;
  for (const need of p.scope) {
    const positions = sig.params.flatMap((n, i) => (n === need ? [i] : []));
    if (positions.length === 0 || positions.some((i) => parsed.values[i] !== scope[need])) return false;
  }
  return true;
}

export function classifyStatement(parsed) {
  for (const id of Object.keys(POINT_TABLE)) {
    const p = POINT_TABLE[id];
    if (p.sig !== null && SIGS[p.sig].text === parsed.text && parsed.values.length === SIGS[p.sig].params.length) return id;
  }
  if (BEGIN_TEXTS.has(parsed.text)) return 'begin';
  if (parsed.text === 'COMMIT') return 'commit';
  if (parsed.text === 'ROLLBACK') return 'rollback';
  if (/^\s*(insert|update|delete)\b/i.test(parsed.text)) return 'unclassified-write'; // detection only, never a match
  return 'other';
}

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
    unclassified: 0, errors: [], points: [], roles: [], barrierSeq: 0, finished: false,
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
      if (kind === 'begin') { st.inTx = true; return forward(); }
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
