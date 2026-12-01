// LIB-E1-R06 T04. PRIVATE fixture row accounting. Same logical measurement rules as the
// production codec (src/internal/row-accounting.ts): a row is the UTF-8 byte length of
// JSON.stringify of a FIXED-ORDER ARRAY holding every persisted column's logical value
// (null for SQL null; bigint as exact decimal text). Reimplemented subset, because the
// production module is private and its registry is keyed to production tables.
import { LibraryError } from '@offscreen/library/server';

export type FixtureColumnKind = 'uuid' | 'text' | 'int' | 'bigint' | 'bool';
export type FixtureColumnSpec = readonly [key: string, sqlName: string, kind: FixtureColumnKind];

const KIB = 1024;

export const FIXTURE_ROW_CAPS: Readonly<Record<string, number>> = {
  fixture_allocation: 4 * KIB,
  fixture_owner: 16 * KIB,
  fixture_publisher_permission: 16 * KIB,
  fixture_scene: 16 * KIB,
  fixture_intent: 2 * 1024 * KIB,
  fixture_campaign: 64 * KIB,
  fixture_operation: 64 * KIB,
  fixture_invocation: 4 * KIB,
  fixture_consultation: 16 * KIB,
  fixture_body: 512 * KIB,
  fixture_result: 32 * KIB,
};

/** Column order = measured order. Must match test/fixtures/schema.ts (checked by a test). */
export const FIXTURE_COLUMNS: Readonly<Record<string, readonly FixtureColumnSpec[]>> = {
  fixture_allocation: [
    ['id', 'id', 'int'],
    ['maxBytes', 'max_bytes', 'bigint'],
    ['usedBytes', 'used_bytes', 'bigint'],
    ['ownerReservedCount', 'owner_reserved_count', 'int'],
    ['openingReservedCount', 'opening_reserved_count', 'int'],
    ['referenceReservedCount', 'reference_reserved_count', 'int'],
    ['operationReservedCount', 'operation_reserved_count', 'int'],
    ['campaignReservedCount', 'campaign_reserved_count', 'int'],
  ],
  fixture_owner: [
    ['id', 'id', 'text'],
    ['enabled', 'enabled', 'bool'],
    ['epoch', 'epoch', 'int'],
  ],
  fixture_publisher_permission: [
    ['id', 'id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['permissionKind', 'permission_kind', 'text'],
    ['purpose', 'purpose', 'text'],
    ['collectionId', 'collection_id', 'uuid'],
    ['releaseId', 'release_id', 'uuid'],
    ['reservedCollectionId', 'reserved_collection_id', 'uuid'],
    ['enabled', 'enabled', 'bool'],
    ['epoch', 'epoch', 'int'],
  ],
  fixture_intent: [
    ['id', 'id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['clientKey', 'client_key', 'text'],
    ['kind', 'kind', 'text'],
    ['state', 'state', 'text'],
    ['originalRequest', 'original_request', 'text'],
    ['requestDigest', 'request_digest', 'text'],
    ['reservedOperationId', 'reserved_operation_id', 'uuid'],
    ['reservedCampaignId', 'reserved_campaign_id', 'uuid'],
    ['reservedReferenceReleaseId', 'reserved_reference_release_id', 'uuid'],
    ['sourceCapture', 'source_capture', 'text'],
    ['issuerCapture', 'issuer_capture', 'text'],
    ['authorClientKey', 'author_client_key', 'text'],
    ['expectedPredecessorDigest', 'expected_predecessor_digest', 'text'],
    ['originalOperationGroupBytes', 'original_operation_group_bytes', 'bigint'],
  ],
  fixture_campaign: [
    ['id', 'id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['genesisView', 'genesis_view', 'text'],
    ['currentView', 'current_view', 'text'],
    ['publishedSceneId', 'published_scene_id', 'uuid'],
    ['activeOperationId', 'active_operation_id', 'uuid'],
  ],
  fixture_operation: [
    ['id', 'id', 'uuid'],
    ['campaignId', 'campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['sceneId', 'scene_id', 'uuid'],
    ['reservedMissionId', 'reserved_mission_id', 'uuid'],
    ['baseView', 'base_view', 'text'],
    ['baseViewDigest', 'base_view_digest', 'text'],
    ['grantVector', 'grant_vector', 'text'],
    ['grantVectorDigest', 'grant_vector_digest', 'text'],
    ['budgetId', 'budget_id', 'uuid'],
    ['phase', 'phase', 'text'],
    ['resultBindingDigest', 'result_binding_digest', 'text'],
    ['intentId', 'intent_id', 'uuid'],
  ],
  fixture_invocation: [
    ['operationId', 'operation_id', 'uuid'],
    ['invocationId', 'invocation_id', 'uuid'],
    ['missionId', 'mission_id', 'uuid'],
    ['logicalPosition', 'logical_position', 'int'],
    ['stageId', 'stage_id', 'uuid'],
    ['expectedFence', 'expected_fence', 'int'],
    ['mutationDigest', 'mutation_digest', 'text'],
    ['scopeCanonical', 'scope_canonical', 'text'],
  ],
  fixture_consultation: [
    ['operationId', 'operation_id', 'uuid'],
    ['consultationId', 'consultation_id', 'uuid'],
    ['scopeCanonical', 'scope_canonical', 'text'],
    ['handleCanonical', 'handle_canonical', 'text'],
    ['projectionId', 'projection_id', 'text'],
    ['byteOffset', 'byte_offset', 'int'],
    ['actualLength', 'actual_length', 'int'],
    ['sliceSha256', 'slice_sha256', 'text'],
    ['grantsCanonical', 'grants_canonical', 'text'],
  ],
  fixture_body: [
    ['operationId', 'operation_id', 'uuid'],
    ['bodyDigest', 'body_digest', 'text'],
    ['canonicalOriginal', 'canonical_original', 'text'],
  ],
  fixture_result: [
    ['operationId', 'operation_id', 'uuid'],
    ['resultDigest', 'result_digest', 'text'],
    ['canonicalOriginal', 'canonical_original', 'text'],
  ],
  fixture_scene: [
    ['id', 'id', 'uuid'],
    ['campaignId', 'campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['operationId', 'operation_id', 'uuid'],
    ['sequence', 'sequence', 'int'],
    ['postView', 'post_view', 'text'],
    ['resultRef', 'result_ref', 'uuid'],
    ['resultDigest', 'result_digest', 'text'],
    ['preparedRef', 'prepared_ref', 'uuid'],
    ['preparedDigest', 'prepared_digest', 'text'],
    ['passageHandle', 'passage_handle', 'text'],
    ['adoptionRefs', 'adoption_refs', 'text'],
  ],
};

const DECIMAL = /^(0|-?[1-9][0-9]*)$/;
const corrupt = (): never => {
  throw new LibraryError('corrupt');
};

function logical(kind: FixtureColumnKind, value: unknown): unknown {
  if (value === null) return null;
  switch (kind) {
    case 'uuid':
    case 'text':
      return typeof value === 'string' ? value : corrupt();
    case 'bool':
      return typeof value === 'boolean' ? value : corrupt();
    case 'int':
      return typeof value === 'number' && Number.isSafeInteger(value) ? value : corrupt();
    case 'bigint':
      if (typeof value === 'bigint') return value.toString(10);
      if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
      if (typeof value === 'string' && DECIMAL.test(value)) return value;
      return corrupt();
  }
}

function columnsOf(table: string): readonly FixtureColumnSpec[] {
  const cols = Object.prototype.hasOwnProperty.call(FIXTURE_COLUMNS, table) ? FIXTURE_COLUMNS[table] : undefined;
  return cols ?? corrupt();
}

export function measureFixtureRowBytes(table: string, row: Readonly<Record<string, unknown>>): number {
  if (row === null || typeof row !== 'object') return corrupt();
  const values: unknown[] = [];
  for (const [key, , kind] of columnsOf(table)) {
    if (!Object.prototype.hasOwnProperty.call(row, key)) corrupt();
    values.push(logical(kind, row[key]));
  }
  return Buffer.byteLength(JSON.stringify(values), 'utf8');
}

export function fixtureRowCap(table: string): number {
  const cap = Object.prototype.hasOwnProperty.call(FIXTURE_ROW_CAPS, table) ? FIXTURE_ROW_CAPS[table] : undefined;
  return cap ?? corrupt();
}

/** Throws limit-exceeded when the COMPLETE actual row exceeds the fixture cap. */
export function assertFixtureRowFits(table: string, row: Readonly<Record<string, unknown>>): number {
  const bytes = measureFixtureRowBytes(table, row);
  if (bytes > fixtureRowCap(table)) throw new LibraryError('limit-exceeded');
  return bytes;
}

/** Validates current locked row merged with the exact changes (the whole prospective row). */
export function assertFixtureProspectiveRowFits(
  table: string,
  currentRow: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  const known = new Set(columnsOf(table).map((c) => c[0]));
  for (const k of Object.keys(changes)) if (!known.has(k)) corrupt();
  return assertFixtureRowFits(table, { ...currentRow, ...changes });
}
