// Exact projection validation and consultation conservation registry (CONSTRUCTION §3, P2/I4).
//
// Detached data only: no storage, authorization, IO or shared module state. Every registry is created
// by `createConsultRegistry` and owned by its caller. Shape failures are invalid-capture in the
// initial phase and evidence-mismatch in the late phase; upper work bounds are limit-exceeded.

import { scalarCount, shaText, utf8Bytes } from './commitments.js';
import { NarrativeFault } from './contracts.js';
import type {
  Authority,
  G,
  H,
  Projection,
  ReferencePurpose,
  RefusalCode,
  Role,
  S,
  TimeLabel,
  UUID,
  V,
} from './contracts.js';

export type ProjectionPhase = 'initial' | 'late';
/** The trusted base values a consultation must agree with exactly. */
export type ProjectionContext = { scope: S; view: V; grants: readonly G[] };
/** Exact meaning of a consulted range: role, authority, reference purpose, time label, text. */
export type ConsultMeaning = readonly [Role, Authority, ReferencePurpose | null, TimeLabel, string];
export type ConsultRegistry = { ids: Set<UUID>; meaningByKey: Map<string, ConsultMeaning> };

export const MAX_INITIAL_PROJECTIONS = 8;
/** Consulted records across initial and later delivered evidence (NARRATIVE-V1 §3). */
export const MAX_CONSULTED_RECORDS = 32;
const MAX_INITIAL_BYTES = 2 * 1024;
const MAX_LATE_BYTES = 16 * 1024;
const MAX_SCALARS = 4096;

function shapeCode(phase: ProjectionPhase): RefusalCode {
  return phase === 'initial' ? 'invalid-capture' : 'evidence-mismatch';
}

/** Detached inputs are plain scalars/arrays/null, so compact JSON equality is exact structural equality. */
function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** Exact D02 role/authority/purpose matrix (NARRATIVE-V1 §1.1). */
function roleCompatible(role: Role, authority: Authority, purpose: ReferencePurpose | null): boolean {
  switch (role) {
    case 'lore':
      return (authority === 'canon' || authority === 'attributed') && purpose === null;
    case 'identity':
    case 'relationship':
    case 'narrative-thread':
    case 'source-passage':
      return authority === 'canon' && purpose === null;
    case 'private-possibility':
      return authority === 'noncanonical' && purpose === null;
    case 'world-reference':
      return authority === 'source' && purpose === 'world';
    case 'rule-reference':
      return authority === 'source' && purpose === 'rule';
    case 'premise':
    case 'creative-guidance':
    case 'orientation':
      return authority === 'source' && purpose === null;
  }
}

/** Registry key: JSON of [H, projectionId, offset, actualLength]. */
export function consultKey(projection: Projection): string {
  const record = projection[1];
  return JSON.stringify([record[2], record[3], record[4], record[5]]);
}

function meaningOf(projection: Projection): ConsultMeaning {
  return [projection[2], projection[3], projection[4], projection[5], projection[6]];
}

/**
 * Validates one already-parsed detached projection against the base S/V/G. Order: upper bounds on the
 * text (limit-exceeded), then every exact relation (phase shape code). Throws NarrativeFault.
 * Invariant: no registry is read or changed.
 */
export function validateProjection(
  projection: Projection,
  input: ProjectionContext,
  phase: ProjectionPhase,
): void {
  const bad = shapeCode(phase);
  const record = projection[1];
  const text = projection[6];
  let bytes: number;
  let scalars: number;
  try {
    bytes = utf8Bytes(text);
    scalars = scalarCount(text);
  } catch {
    throw new NarrativeFault(bad); // malformed Unicode
  }
  if (bytes > (phase === 'initial' ? MAX_INITIAL_BYTES : MAX_LATE_BYTES) || scalars > MAX_SCALARS) {
    throw new NarrativeFault('limit-exceeded');
  }
  if (record[7].length > 4) throw new NarrativeFault('limit-exceeded'); // G[] 0..4

  const offset = record[4];
  const length = record[5];
  if (
    !Number.isSafeInteger(offset) ||
    offset < 0 ||
    !Number.isSafeInteger(length) ||
    length < 1 ||
    length > MAX_SCALARS ||
    !Number.isSafeInteger(offset + length) // no overflow
  ) {
    throw new NarrativeFault(bad);
  }
  if (scalars < 1 || scalars !== length) throw new NarrativeFault(bad);
  if (!roleCompatible(projection[2], projection[3], projection[4])) throw new NarrativeFault(bad);
  if (record[3] !== (projection[2] === 'source-passage' ? 'passage-text.v1' : 'markdown.v1')) {
    throw new NarrativeFault(bad);
  }
  if (!same(record[1], input.scope)) throw new NarrativeFault(bad);
  const handle: H = record[2];
  if (!same(handle[0], input.view)) throw new NarrativeFault(bad);
  if (!same(record[7], input.grants)) throw new NarrativeFault(bad);
  if (record[6] !== shaText(text)) throw new NarrativeFault(bad);
}

export function createConsultRegistry(): ConsultRegistry {
  return { ids: new Set<UUID>(), meaningByKey: new Map<string, ConsultMeaning>() };
}

/**
 * Records one VALIDATED projection (call validateProjection first; this does not re-check S/V/G or SHA).
 * Rejects a reused consultation ID and any same-key metadata/bytes conflict; same key with a new ID
 * and identical meaning is accepted (ID recorded, key meaning unchanged). More than
 * MAX_CONSULTED_RECORDS IDs is limit-exceeded. Invariant: all checks precede mutation.
 */
export function addConsultation(
  registry: ConsultRegistry,
  projection: Projection,
  phase: ProjectionPhase,
): void {
  const bad = shapeCode(phase);
  const id = projection[1][0];
  if (registry.ids.has(id)) throw new NarrativeFault(bad);
  const key = consultKey(projection);
  const meaning = meaningOf(projection);
  const existing = registry.meaningByKey.get(key);
  if (existing !== undefined && !same(existing, meaning)) throw new NarrativeFault(bad);
  if (registry.ids.size >= MAX_CONSULTED_RECORDS) throw new NarrativeFault('limit-exceeded');
  registry.ids.add(id);
  if (existing === undefined) registry.meaningByKey.set(key, meaning);
}

/** True when the exact H/projection/range is already registered (first presented wins, no new alias). */
export function hasConsultKey(registry: ConsultRegistry, projection: Projection): boolean {
  return registry.meaningByKey.has(consultKey(projection));
}

/**
 * Required-first stable order, with agreeing repeated keys reduced to the first one in that order.
 * Input must already be validated and registry-consistent (agreement is not re-checked here).
 * The result is the only material eligible for presentation aliases; omitted/duplicate rows get none.
 */
export function presentableProjections(projections: readonly Projection[]): readonly Projection[] {
  const ordered = [
    ...projections.filter((projection) => projection[0]),
    ...projections.filter((projection) => !projection[0]),
  ];
  const seen = new Set<string>();
  const result: Projection[] = [];
  for (const projection of ordered) {
    const key = consultKey(projection);
    if (seen.has(key)) continue;
    seen.add(key);
    result.push(projection);
  }
  return result;
}

/**
 * P2 step over already-parsed initial projections in supplied order: count <=8 (limit-exceeded), then
 * validate and register EVERY record (including ones budgeting may later skip). Returns the fresh
 * registry; callers derive presentation with presentableProjections.
 */
export function registerInitialProjections(
  projections: readonly Projection[],
  input: ProjectionContext,
): ConsultRegistry {
  if (projections.length > MAX_INITIAL_PROJECTIONS) throw new NarrativeFault('limit-exceeded');
  const registry = createConsultRegistry();
  for (const projection of projections) {
    validateProjection(projection, input, 'initial');
    addConsultation(registry, projection, 'initial');
  }
  return registry;
}
