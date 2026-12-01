// LIB-E1-R06 T01. Private logical-row codec and production row-cap registry.
// Pure, no I/O. Not exported from the package entrypoint. A row is measured as
// the exact UTF-8 byte length of JSON.stringify of a FIXED-ORDER ARRAY holding
// EVERY persisted column's logical value (null for SQL null). A declared column
// missing from the supplied row is corruption, never silently omitted.
import { LibraryError } from '../server/capture.js';
import {
  BUDGET_BINDING_CANONICAL_UTF8_CAP,
  MUTATION_CANONICAL_UTF8_CAP,
  OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP,
  PASSAGE_PREPARATION_CANONICAL_UTF8_CAP,
} from './capacity.js';

export type ColumnKind = 'uuid' | 'text' | 'int' | 'bigint' | 'jsonb' | 'timestamp' | 'canonical';

/** [row property key, SQL column name, kind]. Order is the measured order. */
export type ColumnSpec = readonly [key: string, sqlName: string, kind: ColumnKind];

const KIB = 1024;

/** Explicit column order for all 20 production tables (keyed by SQL table name). */
export const ROW_COLUMNS: Readonly<Record<string, readonly ColumnSpec[]>> = {
  library_active_artifact: [
    ['stageId', 'stage_id', 'uuid'],
    ['artifactId', 'artifact_id', 'uuid'],
    ['versionId', 'version_id', 'uuid'],
    ['targetPath', 'target_path', 'text'],
    ['targetSlotId', 'target_slot_id', 'uuid'],
  ],
  library_adoption: [
    ['stageId', 'stage_id', 'uuid'],
    ['receiptId', 'receipt_id', 'uuid'],
    ['receiptDigest', 'receipt_digest', 'text'],
    ['preparationId', 'preparation_id', 'uuid'],
    ['admittedLibraryId', 'admitted_library_id', 'uuid'],
    ['admittedOrdinal', 'admitted_ordinal', 'int'],
    ['admittedRootId', 'admitted_root_id', 'uuid'],
    ['passageLibraryId', 'passage_library_id', 'uuid'],
    ['passageSlotId', 'passage_slot_id', 'uuid'],
    ['passageMemberVersionId', 'passage_member_version_id', 'uuid'],
  ],
  library_artifact_version: [
    ['stageId', 'stage_id', 'uuid'],
    ['artifactId', 'artifact_id', 'uuid'],
    ['versionId', 'version_id', 'uuid'],
    ['kind', 'kind', 'text'],
    ['scopeId', 'scope_id', 'uuid'],
    ['documentId', 'document_id', 'uuid'],
    ['revisionId', 'revision_id', 'text'],
    ['generation', 'generation', 'bigint'],
    ['targetPath', 'target_path', 'text'],
    ['targetSlotId', 'target_slot_id', 'uuid'],
    ['targetBaseLibraryId', 'target_base_library_id', 'uuid'],
    ['targetBaseSlotId', 'target_base_slot_id', 'uuid'],
    ['targetBaseVersionId', 'target_base_version_id', 'uuid'],
    ['baseRootLibraryId', 'base_root_library_id', 'uuid'],
    ['baseRootOrdinal', 'base_root_ordinal', 'int'],
    ['baseRootId', 'base_root_id', 'uuid'],
    ['metadata', 'metadata', 'jsonb'],
    ['creatingInvocationId', 'creating_invocation_id', 'uuid'],
  ],
  library_attachment: [
    ['setId', 'set_id', 'uuid'],
    ['id', 'id', 'uuid'],
    ['alias', 'alias', 'text'],
    ['purpose', 'purpose', 'text'],
    ['releaseId', 'release_id', 'uuid'],
  ],
  library_attachment_grant: [
    ['setId', 'set_id', 'uuid'],
    ['attachmentId', 'attachment_id', 'uuid'],
    ['grantId', 'grant_id', 'uuid'],
    ['state', 'state', 'text'],
    ['epoch', 'epoch', 'int'],
  ],
  library_attachment_set: [
    ['id', 'id', 'uuid'],
    ['storyLibraryId', 'story_library_id', 'uuid'],
    ['digest', 'digest', 'text'],
    ['format', 'format', 'text'],
    ['storyAttachmentId', 'story_attachment_id', 'uuid'],
  ],
  library_budget_charge: [
    ['id', 'id', 'uuid'],
    ['budgetId', 'budget_id', 'uuid'],
    ['chargeKind', 'charge_kind', 'text'],
    ['logicalKey', 'logical_key', 'uuid'],
    ['bindingCanonical', 'binding_canonical', 'canonical'],
    ['bindingDigest', 'binding_digest', 'text'],
    ['units', 'units', 'int'],
    ['chargedBytes', 'charged_bytes', 'bigint'],
  ],
  library_collection: [
    ['id', 'id', 'uuid'],
    ['scopeId', 'scope_id', 'uuid'],
    ['kind', 'kind', 'text'],
    ['campaignId', 'campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['referencePurpose', 'reference_purpose', 'text'],
  ],
  library_fixture_budget: [
    ['id', 'id', 'uuid'],
    ['maxOpeningIntents', 'max_opening_intents', 'int'],
    ['maxOperationKeys', 'max_operation_keys', 'int'],
    ['maxReferenceIntents', 'max_reference_intents', 'int'],
    ['maxWriteUnits', 'max_write_units', 'int'],
    ['maxLogicalBytes', 'max_logical_bytes', 'bigint'],
    ['openingCount', 'opening_count', 'int'],
    ['operationCount', 'operation_count', 'int'],
    ['referenceCount', 'reference_count', 'int'],
    ['writeUnitsCharged', 'write_units_charged', 'int'],
    ['logicalBytesCharged', 'logical_bytes_charged', 'bigint'],
  ],
  library_member_slot: [
    ['libraryId', 'library_id', 'uuid'],
    ['id', 'id', 'uuid'],
    ['scopeId', 'scope_id', 'uuid'],
    ['documentId', 'document_id', 'uuid'],
    ['path', 'path', 'text'],
    ['bornOrdinal', 'born_ordinal', 'int'],
  ],
  library_member_version: [
    ['libraryId', 'library_id', 'uuid'],
    ['slotId', 'slot_id', 'uuid'],
    ['ordinal', 'ordinal', 'int'],
    ['id', 'id', 'uuid'],
    ['scopeId', 'scope_id', 'uuid'],
    ['documentId', 'document_id', 'uuid'],
    ['revisionId', 'revision_id', 'text'],
    ['generation', 'generation', 'bigint'],
    ['title', 'title', 'text'],
    ['role', 'role', 'text'],
    ['authority', 'authority', 'text'],
    ['visibility', 'visibility', 'text'],
    ['provenance', 'provenance', 'jsonb'],
  ],
  library_mutation: [
    ['stageId', 'stage_id', 'uuid'],
    ['invocationId', 'invocation_id', 'uuid'],
    ['requestDigest', 'request_digest', 'text'],
    ['requestCanonical', 'request_canonical', 'canonical'],
    ['scopeId', 'scope_id', 'uuid'],
    ['namespaceDigest', 'namespace_digest', 'text'],
    ['expectedFence', 'expected_fence', 'int'],
    ['reservedArtifactId', 'reserved_artifact_id', 'uuid'],
    ['reservedDocumentId', 'reserved_document_id', 'uuid'],
    ['reservedArtifactVersionId', 'reserved_artifact_version_id', 'uuid'],
    ['baseArtifactId', 'base_artifact_id', 'uuid'],
    ['baseArtifactVersionId', 'base_artifact_version_id', 'uuid'],
    ['baseLibraryId', 'base_library_id', 'uuid'],
    ['baseSlotId', 'base_slot_id', 'uuid'],
    ['baseMemberVersionId', 'base_member_version_id', 'uuid'],
    ['status', 'status', 'text'],
    ['settledFence', 'settled_fence', 'int'],
    ['settledDigest', 'settled_digest', 'text'],
    ['outcomeCode', 'outcome_code', 'text'],
    ['attemptCount', 'attempt_count', 'int'],
    ['permitState', 'permit_state', 'jsonb'],
  ],
  library_opening_preparation: [
    ['id', 'id', 'uuid'],
    ['reservedCampaignId', 'reserved_campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['clientKey', 'client_key', 'text'],
    ['requestDigest', 'request_digest', 'text'],
    ['requestCanonical', 'request_canonical', 'canonical'],
    ['reservedOperationId', 'reserved_operation_id', 'uuid'],
    ['reservedMissionId', 'reserved_mission_id', 'uuid'],
    ['reservedSceneId', 'reserved_scene_id', 'uuid'],
    ['reservedLibraryId', 'reserved_library_id', 'uuid'],
    ['reservedGenesisRootId', 'reserved_genesis_root_id', 'uuid'],
    ['reservedAttachmentSetId', 'reserved_attachment_set_id', 'uuid'],
    ['reservedStoryAttachmentId', 'reserved_story_attachment_id', 'uuid'],
    ['scopeId', 'scope_id', 'uuid'],
    ['namespaceDigest', 'namespace_digest', 'text'],
    ['budgetId', 'budget_id', 'uuid'],
    ['sourceGrantSelection', 'source_grant_selection', 'jsonb'],
    ['status', 'status', 'text'],
    ['verifiedPreparationDigest', 'verified_preparation_digest', 'text'],
    ['attemptCount', 'attempt_count', 'int'],
    ['permitState', 'permit_state', 'jsonb'],
  ],
  library_preparation: [
    ['stageId', 'stage_id', 'uuid'],
    ['id', 'id', 'uuid'],
    ['sealId', 'seal_id', 'uuid'],
    ['scopeId', 'scope_id', 'uuid'],
    ['namespaceDigest', 'namespace_digest', 'text'],
    ['requestCanonical', 'request_canonical', 'canonical'],
    ['requestDigest', 'request_digest', 'text'],
    ['resultRefId', 'result_ref_id', 'uuid'],
    ['resultDigest', 'result_digest', 'text'],
    ['bodyRefId', 'body_ref_id', 'uuid'],
    ['bodyDigest', 'body_digest', 'text'],
    ['reservedRootId', 'reserved_root_id', 'uuid'],
    ['reservedPassageSlotId', 'reserved_passage_slot_id', 'uuid'],
    ['reservedPassageMemberVersionId', 'reserved_passage_member_version_id', 'uuid'],
    ['sparseDelta', 'sparse_delta', 'jsonb'],
    ['status', 'status', 'text'],
    ['verifiedReceiptDigest', 'verified_receipt_digest', 'text'],
    ['attemptCount', 'attempt_count', 'int'],
    ['permitState', 'permit_state', 'jsonb'],
  ],
  library_reference_preparation: [
    ['id', 'id', 'uuid'],
    ['authorId', 'author_id', 'text'],
    ['clientKey', 'client_key', 'text'],
    ['libraryId', 'library_id', 'uuid'],
    ['referencePurpose', 'reference_purpose', 'text'],
    ['scopeId', 'scope_id', 'uuid'],
    ['namespaceDigest', 'namespace_digest', 'text'],
    ['parentLibraryId', 'parent_library_id', 'uuid'],
    ['parentOrdinal', 'parent_ordinal', 'int'],
    ['parentRootId', 'parent_root_id', 'uuid'],
    ['reservedRootId', 'reserved_root_id', 'uuid'],
    ['reservedReleaseId', 'reserved_release_id', 'uuid'],
    ['releaseLabel', 'release_label', 'text'],
    ['requestCanonical', 'request_canonical', 'canonical'],
    ['requestDigest', 'request_digest', 'text'],
    ['expectedAuthorBinding', 'expected_author_binding', 'jsonb'],
    ['budgetId', 'budget_id', 'uuid'],
    ['status', 'status', 'text'],
    ['verifiedReceiptDigest', 'verified_receipt_digest', 'text'],
    ['attemptCount', 'attempt_count', 'int'],
    ['permitState', 'permit_state', 'jsonb'],
  ],
  library_release: [
    ['id', 'id', 'uuid'],
    ['libraryId', 'library_id', 'uuid'],
    ['ordinal', 'ordinal', 'int'],
    ['rootId', 'root_id', 'uuid'],
    ['label', 'label', 'text'],
    ['eligibility', 'eligibility', 'text'],
    ['epoch', 'epoch', 'int'],
  ],
  library_root: [
    ['libraryId', 'library_id', 'uuid'],
    ['ordinal', 'ordinal', 'int'],
    ['id', 'id', 'uuid'],
    ['digest', 'digest', 'text'],
    ['format', 'format', 'text'],
    ['parentOrdinal', 'parent_ordinal', 'int'],
    ['parentId', 'parent_id', 'uuid'],
    ['memberCount', 'member_count', 'int'],
    ['deltaMetadata', 'delta_metadata', 'jsonb'],
  ],
  library_scope: [
    ['id', 'id', 'uuid'],
    ['kind', 'kind', 'text'],
    ['reservationIntentId', 'reservation_intent_id', 'uuid'],
    ['namespaceDescriptor', 'namespace_descriptor', 'text'],
    ['namespaceDigest', 'namespace_digest', 'text'],
    ['deploymentId', 'deployment_id', 'uuid'],
    ['bucket', 'bucket', 'text'],
  ],
  library_seal: [
    ['stageId', 'stage_id', 'uuid'],
    ['id', 'id', 'uuid'],
    ['digest', 'digest', 'text'],
    ['fence', 'fence', 'int'],
    ['bodyRefId', 'body_ref_id', 'uuid'],
    ['bodyDigest', 'body_digest', 'text'],
    ['selectedArtifactVersions', 'selected_artifact_versions', 'jsonb'],
    ['capturedGrantTuples', 'captured_grant_tuples', 'jsonb'],
    ['evidence', 'evidence', 'jsonb'],
  ],
  library_stage: [
    ['id', 'id', 'uuid'],
    ['missionId', 'mission_id', 'uuid'],
    ['operationId', 'operation_id', 'uuid'],
    ['campaignId', 'campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['storyLibraryId', 'story_library_id', 'uuid'],
    ['storyOrdinal', 'story_ordinal', 'int'],
    ['storyRootId', 'story_root_id', 'uuid'],
    ['attachmentSetId', 'attachment_set_id', 'uuid'],
    ['storyScopeId', 'story_scope_id', 'uuid'],
    ['capturedGrantTuples', 'captured_grant_tuples', 'jsonb'],
    ['fence', 'fence', 'int'],
    ['state', 'state', 'text'],
    ['pendingInvocationId', 'pending_invocation_id', 'uuid'],
  ],
};

export type LibraryTableName = keyof typeof ROW_COLUMNS & string;

/** Production complete-row caps in bytes. */
export const ROW_CAPS: Readonly<Record<string, number>> = {
  library_scope: 4 * KIB,
  library_collection: 4 * KIB,
  library_member_slot: 4 * KIB,
  library_release: 4 * KIB,
  library_attachment: 4 * KIB,
  library_attachment_grant: 4 * KIB,
  library_active_artifact: 4 * KIB,
  library_fixture_budget: 4 * KIB,
  library_budget_charge: 4 * KIB,
  library_attachment_set: 8 * KIB,
  library_stage: 64 * KIB,
  library_member_version: 64 * KIB,
  library_artifact_version: 64 * KIB,
  library_mutation: 160 * KIB,
  library_root: 512 * KIB,
  library_seal: 512 * KIB,
  library_preparation: 1024 * KIB,
  library_adoption: 16 * KIB,
  library_opening_preparation: 2048 * KIB,
  library_reference_preparation: 2048 * KIB,
};

/**
 * Physical UTF-8 byte cap of each canonical-text payload column. Separate from,
 * and tighter than, the complete-row cap; values come from capacity.ts. The
 * opening/reference constant is applied by publication.ts to the same canonical
 * request text that is stored in request_canonical.
 */
export const CANONICAL_TEXT_CAPS: Readonly<Record<string, number>> = {
  'library_mutation.request_canonical': MUTATION_CANONICAL_UTF8_CAP,
  'library_preparation.request_canonical': PASSAGE_PREPARATION_CANONICAL_UTF8_CAP,
  'library_opening_preparation.request_canonical': OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP,
  'library_reference_preparation.request_canonical': OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP,
  'library_budget_charge.binding_canonical': BUDGET_BINDING_CANONICAL_UTF8_CAP,
};

const MAX_DEPTH = 64;
const MAX_NODES = 1_000_000;
const DECIMAL = /^(0|-?[1-9][0-9]*)$/;

const corrupt = (): never => {
  throw new LibraryError('corrupt');
};

function checkJson(value: unknown, depth: number, budget: { n: number }): void {
  if (++budget.n > MAX_NODES || depth > MAX_DEPTH) throw new LibraryError('limit-exceeded');
  if (value === null) return;
  switch (typeof value) {
    case 'string':
    case 'boolean':
      return;
    case 'number':
      if (!Number.isFinite(value)) corrupt();
      return;
    case 'object': {
      if (Array.isArray(value)) {
        for (let i = 0; i < value.length; i++) {
          if (!(i in value)) corrupt();
          checkJson(value[i], depth + 1, budget);
        }
        return;
      }
      const proto = Object.getPrototypeOf(value);
      if (proto !== Object.prototype && proto !== null) corrupt();
      if (Object.getOwnPropertySymbols(value).length > 0) corrupt();
      for (const k of Object.keys(value)) checkJson((value as Record<string, unknown>)[k], depth + 1, budget);
      return;
    }
    default:
      // undefined, bigint, function, symbol
      corrupt();
  }
}

/** Reject cycles (depth bound makes them terminate as limit-exceeded). */
function jsonSafe(value: unknown): unknown {
  checkJson(value, 0, { n: 0 });
  return value;
}

function utf8(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

function logicalValue(table: string, spec: ColumnSpec, value: unknown): unknown {
  const [, sqlName, kind] = spec;
  if (value === null) return null;
  switch (kind) {
    case 'uuid':
    case 'text':
      return typeof value === 'string' ? value : corrupt();
    case 'canonical': {
      if (typeof value !== 'string') return corrupt();
      const cap = CANONICAL_TEXT_CAPS[`${table}.${sqlName}`];
      if (cap !== undefined && utf8(value) > cap) throw new LibraryError('limit-exceeded');
      let parsed: unknown;
      try {
        parsed = JSON.parse(value);
      } catch {
        return corrupt();
      }
      if (!Array.isArray(parsed)) return corrupt();
      jsonSafe(parsed);
      if (JSON.stringify(parsed) !== value) return corrupt();
      return parsed;
    }
    case 'int':
      return typeof value === 'number' && Number.isSafeInteger(value) ? value : corrupt();
    case 'bigint':
      if (typeof value === 'bigint') return value.toString(10);
      if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
      if (typeof value === 'string' && DECIMAL.test(value)) return value;
      return corrupt();
    case 'timestamp': {
      const d = value instanceof Date ? value : corrupt();
      const t = (d as Date).getTime();
      return Number.isNaN(t) ? corrupt() : (d as Date).toISOString();
    }
    case 'jsonb':
      return jsonSafe(value);
  }
}

function columnsOf(table: string): readonly ColumnSpec[] {
  const cols = Object.prototype.hasOwnProperty.call(ROW_COLUMNS, table) ? ROW_COLUMNS[table] : undefined;
  if (cols === undefined) throw new LibraryError('corrupt');
  return cols;
}

/** Exact UTF-8 byte length of the fixed-order logical JSON array of the row. */
export function measureRowBytes(table: string, row: Readonly<Record<string, unknown>>): number {
  if (row === null || typeof row !== 'object') return corrupt();
  const values: unknown[] = [];
  for (const spec of columnsOf(table)) {
    if (!Object.prototype.hasOwnProperty.call(row, spec[0])) corrupt();
    values.push(logicalValue(table, spec, row[spec[0]]));
  }
  return utf8(JSON.stringify(values));
}

export function rowCap(table: string): number {
  const cap = Object.prototype.hasOwnProperty.call(ROW_CAPS, table) ? ROW_CAPS[table] : undefined;
  if (cap === undefined) throw new LibraryError('corrupt');
  return cap;
}

/** Throws limit-exceeded when the complete row exceeds its production cap. */
export function assertRowFits(table: string, row: Readonly<Record<string, unknown>>): number {
  const bytes = measureRowBytes(table, row);
  if (bytes > rowCap(table)) throw new LibraryError('limit-exceeded');
  return bytes;
}

/** Validates the ENTIRE prospective row = current locked row + exact changes. */
export function assertProspectiveRowFits(
  table: string,
  currentRow: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  const known = new Set(columnsOf(table).map((c) => c[0]));
  for (const k of Object.keys(changes)) if (!known.has(k)) corrupt();
  return assertRowFits(table, { ...currentRow, ...changes });
}
