// LIB-E1-R06 T04. PRIVATE fixture row accounting. Same logical measurement rules as the
// production codec (src/internal/row-accounting.ts): a row is the UTF-8 byte length of
// JSON.stringify of a FIXED-ORDER ARRAY holding every persisted column's logical value
// (null for SQL null; bigint as exact decimal text). Reimplemented subset, because the
// production module is private and its registry is keyed to production tables.
import { LibraryError } from '@offscreen/library/server';

/**
 * 'text' is OPAQUE text (identity, digest, client key, projection id): measured as a plain JSON string, never
 * reinterpreted as JSON. 'canonical' is exact canonical JSON text of an ARRAY (production kind). 'canonicalJson' is
 * exact canonical JSON text of an array OR plain object (stored captures/views/handles written by JSON.stringify).
 * Both are decoded, re-encoded exactly, and measured as the DECODED logical value inside the row array.
 */
export type FixtureColumnKind = 'uuid' | 'text' | 'int' | 'bigint' | 'bool' | 'canonical' | 'canonicalJson';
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
    ['originalRequest', 'original_request', 'canonical'],
    ['requestDigest', 'request_digest', 'text'],
    ['reservedOperationId', 'reserved_operation_id', 'uuid'],
    ['reservedCampaignId', 'reserved_campaign_id', 'uuid'],
    ['reservedReferenceReleaseId', 'reserved_reference_release_id', 'uuid'],
    ['sourceCapture', 'source_capture', 'canonicalJson'],
    ['issuerCapture', 'issuer_capture', 'canonicalJson'],
    ['authorClientKey', 'author_client_key', 'text'],
    ['expectedPredecessorDigest', 'expected_predecessor_digest', 'text'],
    ['originalOperationGroupBytes', 'original_operation_group_bytes', 'bigint'],
  ],
  fixture_campaign: [
    ['id', 'id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['genesisView', 'genesis_view', 'canonicalJson'],
    ['currentView', 'current_view', 'canonicalJson'],
    ['publishedSceneId', 'published_scene_id', 'uuid'],
    ['activeOperationId', 'active_operation_id', 'uuid'],
  ],
  fixture_operation: [
    ['id', 'id', 'uuid'],
    ['campaignId', 'campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['sceneId', 'scene_id', 'uuid'],
    ['reservedMissionId', 'reserved_mission_id', 'uuid'],
    ['baseView', 'base_view', 'canonicalJson'],
    ['baseViewDigest', 'base_view_digest', 'text'],
    ['grantVector', 'grant_vector', 'canonical'],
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
    ['scopeCanonical', 'scope_canonical', 'canonicalJson'],
  ],
  fixture_consultation: [
    ['operationId', 'operation_id', 'uuid'],
    ['consultationId', 'consultation_id', 'uuid'],
    ['scopeCanonical', 'scope_canonical', 'canonicalJson'],
    ['handleCanonical', 'handle_canonical', 'canonicalJson'],
    ['projectionId', 'projection_id', 'text'],
    ['byteOffset', 'byte_offset', 'int'],
    ['actualLength', 'actual_length', 'int'],
    ['sliceSha256', 'slice_sha256', 'text'],
    ['grantsCanonical', 'grants_canonical', 'canonical'],
  ],
  fixture_body: [
    ['operationId', 'operation_id', 'uuid'],
    ['bodyDigest', 'body_digest', 'text'],
    ['canonicalOriginal', 'canonical_original', 'canonical'],
  ],
  fixture_result: [
    ['operationId', 'operation_id', 'uuid'],
    ['resultDigest', 'result_digest', 'text'],
    ['canonicalOriginal', 'canonical_original', 'canonical'],
  ],
  fixture_scene: [
    ['id', 'id', 'uuid'],
    ['campaignId', 'campaign_id', 'uuid'],
    ['ownerId', 'owner_id', 'text'],
    ['operationId', 'operation_id', 'uuid'],
    ['sequence', 'sequence', 'int'],
    ['postView', 'post_view', 'canonicalJson'],
    ['resultRef', 'result_ref', 'uuid'],
    ['resultDigest', 'result_digest', 'text'],
    ['preparedRef', 'prepared_ref', 'uuid'],
    ['preparedDigest', 'prepared_digest', 'text'],
    ['passageHandle', 'passage_handle', 'canonicalJson'],
    ['adoptionRefs', 'adoption_refs', 'canonicalJson'],
  ],
};

/**
 * Physical UTF-8 byte cap of each canonical text column, enforced separately from the complete-row logical cap.
 * Equals the tighter existing SQL octet_length CHECK where one exists (test/fixtures/schema.ts); otherwise the
 * table row cap (a canonical text cannot usefully exceed its row).
 */
export const FIXTURE_CANONICAL_TEXT_CAPS: Readonly<Record<string, number>> = {
  'fixture_intent.original_request': 2 * 1024 * KIB,
  'fixture_intent.source_capture': 2 * 1024 * KIB,
  'fixture_intent.issuer_capture': 2 * 1024 * KIB,
  'fixture_campaign.genesis_view': 64 * KIB,
  'fixture_campaign.current_view': 64 * KIB,
  'fixture_operation.base_view': 64 * KIB,
  'fixture_operation.grant_vector': 64 * KIB,
  'fixture_invocation.scope_canonical': 4 * KIB,
  'fixture_consultation.scope_canonical': 16 * KIB,
  'fixture_consultation.handle_canonical': 16 * KIB,
  'fixture_consultation.grants_canonical': 16 * KIB,
  'fixture_body.canonical_original': 512 * KIB,
  'fixture_result.canonical_original': 32 * KIB,
  'fixture_scene.post_view': 16 * KIB,
  'fixture_scene.passage_handle': 16 * KIB,
  'fixture_scene.adoption_refs': 16 * KIB,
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
    case 'object':
      if (Array.isArray(value)) {
        for (const item of value) checkJson(item, depth + 1, budget);
        return;
      }
      for (const k of Object.keys(value)) checkJson((value as Record<string, unknown>)[k], depth + 1, budget);
      return;
    default:
      corrupt();
  }
}

/**
 * Validates one canonical text column: physical byte cap, JSON parse, array (or plain object for
 * 'canonicalJson'), supported values, EXACT canonical re-encode. Returns the DECODED logical value.
 */
export function decodeFixtureCanonicalText(
  table: string,
  sqlName: string,
  kind: 'canonical' | 'canonicalJson',
  value: unknown,
): unknown {
  if (typeof value !== 'string') return corrupt();
  const cap = FIXTURE_CANONICAL_TEXT_CAPS[`${table}.${sqlName}`];
  if (cap === undefined) return corrupt();
  if (Buffer.byteLength(value, 'utf8') > cap) throw new LibraryError('limit-exceeded');
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    return corrupt();
  }
  const isArray = Array.isArray(parsed);
  const isObject = parsed !== null && typeof parsed === 'object' && !isArray;
  if (!(isArray || (kind === 'canonicalJson' && isObject))) return corrupt();
  checkJson(parsed, 0, { n: 0 });
  if (JSON.stringify(parsed) !== value) return corrupt();
  return parsed;
}

function logical(table: string, sqlName: string, kind: FixtureColumnKind, value: unknown): unknown {
  if (value === null) return null;
  switch (kind) {
    case 'canonical':
    case 'canonicalJson':
      return decodeFixtureCanonicalText(table, sqlName, kind, value);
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
  for (const [key, sqlName, kind] of columnsOf(table)) {
    if (!Object.prototype.hasOwnProperty.call(row, key)) corrupt();
    values.push(logical(table, sqlName, kind, row[key]));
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
