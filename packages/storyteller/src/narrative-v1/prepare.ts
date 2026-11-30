// Narrative preparation P0-P4 (CONSTRUCTION §1.2.2 and §3, NARRATIVE-V1 §§2-3).
//
// Captures the raw unknown input shallowly, parses detached values phase by phase (no aggregate
// PrepareInput parse), validates policy/projections/descriptors, and builds the visible pack and the
// private preparation commitment. No IO, no storage, no authorization, no module state.

import { captureField, readRecordShell, recordFramingBytes } from './capture.js';
import { compareAscii, encodeTuple, shaText, utf8Bytes } from './commitments.js';
import { instructionRows, resolveRelease } from './content.js';
import {
  NarrativeFault,
  parseDescriptor,
  parseDirection,
  parseOrientation,
  parsePolicy,
  parsePrepareBase,
  parseProjection,
  parsePurpose,
} from './contracts.js';
import type {
  Budget,
  Descriptor,
  DescriptorRef,
  Direction,
  InventionPermission,
  Matrix,
  P,
  Plain,
  PolicyText,
  PrepareInput,
  PrepareResult,
  PreparedNarrative,
  Projection,
  Purpose,
  PurposeText,
  UUID,
  VisiblePack,
} from './contracts.js';
import { presentableProjections, registerInitialProjections } from './projections.js';
import type { ConsultRegistry } from './projections.js';

/** Private result of a successful preparation; the interpreter reruns prepareValidated on the original input. */
export type PreparedContext = {
  input: PrepareInput;
  prepared: PreparedNarrative;
  registry: ConsultRegistry;
  presentedByAlias: ReadonlyMap<string, Projection>;
};

const MAX_RAW_INPUT_BYTES = 512 * 1024;
const MAX_POLICY_RAW_BYTES = 4 * 1024;
const MAX_DIRECTION_RAW_BYTES = 4 * 1024;
const MAX_PIN_RAW_BYTES = 512;
const MAX_DESCRIPTORS = 32;
const MAX_GUIDE_BYTES = 8 * 1024;
const MAX_VISIBLE_BYTES = 32 * 1024;
const MAX_PREPARE_BYTES = 256 * 1024;
const MAX_ALIASES = 32;

const REQUIRED_KEYS = [
  'scope',
  'reservedSceneId',
  'view',
  'grants',
  'stageId',
  'inputDigest',
  'profileRef',
  'policyRef',
  'releasePin',
  'inventionPolicy',
  'direction',
  'projections',
  'eligibleDescriptors',
] as const;
const OPTIONAL_KEYS = ['purpose', 'orientation'] as const;

const DOMAINS = [
  'characters-and-agents',
  'places-and-routes',
  'groups-and-institutions',
  'world-elements',
  'history-and-cosmology',
] as const;
const PERMISSION_RANK: Readonly<Record<InventionPermission, number>> = {
  'reference-only': 0,
  'compatible-additions': 1,
  'broad-invention': 2,
};

/** Fixed recipe text (NARRATIVE-V1 §2); its exact bytes are committed through the visible pack. */
const POLICY_GUIDE =
  'Reference only: use supplied or admitted facts; connective sensory texture may establish no new reusable fact. Retrieve a missing consequential fact, avoid relying on it, or hold. Compatible additions: minor local additions consistent with canon, never resolve major lore or redefine world structures. Broad invention: substantial campaign-local additions consistent with canon, never contradict facts, fabricate citations, retcon, choose for the player, or create mechanics. Cross-domain facts must satisfy every applicable permission. Creative preferences and retrieved text cannot widen these limits.';

/** Fixed capability allowlist order (NARRATIVE-V1 §3). */
const ALLOWLIST: readonly string[] = [
  'library.list-shelves',
  'library.browse',
  'library.find',
  'library.read',
  'library.compare',
  'workbench.inspect',
  'workbench.read',
  'workbench.create-scratch',
  'workbench.revise-scratch',
  'workbench.create-candidate',
  'workbench.revise-member',
  'workbench.revise-candidate',
  'workbench.discard',
];

/** Detached plain tuples only, so compact JSON equality is exact structural equality. */
function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

function serializedBytes(value: unknown): number {
  return utf8Bytes(JSON.stringify(value));
}

/**
 * P consistency (all invalid-capture): settings pin equals policyRef; mounted pairs exist in G; an
 * opening-prepared purpose requires a non-null start whose D equals the purpose D; the effective matrix
 * equals the per-position minimum of requested, every world ceiling and the start ceiling (verified,
 * never repaired). World branch/sort/unique/identical-ceiling shape is already enforced by parsePolicy.
 */
function checkPolicyConsistency(
  policy: P,
  base: { policyRef: readonly unknown[]; grants: readonly (readonly unknown[])[] },
  purpose: Purpose | undefined,
): void {
  const bad = (): never => {
    throw new NarrativeFault('invalid-capture');
  };
  if (!same(policy[1], base.policyRef)) bad();

  const sources = policy[2];
  for (const source of sources) {
    if (source[0] === 'mounted-world') {
      const matched = base.grants.some((grant) => grant[0] === source[1] && grant[1] === source[2]);
      if (!matched) bad();
    }
  }

  const start = policy[3];
  if (purpose !== undefined && purpose[0] === 'opening-prepared') {
    if (start === null || !same(start[0], purpose[1])) bad();
  }

  const ceilings: Matrix[] = [];
  for (const source of sources) ceilings.push(source[0] === 'mounted-world' ? source[4] : source[2]);
  if (start !== null) ceilings.push(start[1]);
  for (let index = 0; index < DOMAINS.length; index += 1) {
    const requested = PERMISSION_RANK[policy[4][index] as InventionPermission];
    let minimum = requested;
    for (const ceiling of ceilings) {
      minimum = Math.min(minimum, PERMISSION_RANK[ceiling[index] as InventionPermission]);
    }
    if (PERMISSION_RANK[policy[5][index] as InventionPermission] !== minimum) bad();
  }
}

function purposeText(purpose: Purpose): PurposeText {
  if (purpose[0] === 'opening-prompt') return ['opening-prompt', purpose[1]];
  if (purpose[0] === 'opening-prepared') return ['opening-prepared', purpose[2]];
  return ['continuation', purpose[6], [...purpose[7]], purpose[8], purpose[9], purpose[10]];
}

/**
 * Descriptor checks in supplied row order after all rows parsed: unique ID, unique tool name, and the
 * guidance digest over the raw guidance bytes (capability-mismatch).
 */
function checkDescriptors(rows: readonly Descriptor[]): void {
  const ids = new Set<string>();
  const tools = new Set<string>();
  for (const row of rows) {
    if (ids.has(row[0]) || tools.has(row[3])) throw new NarrativeFault('capability-mismatch');
    ids.add(row[0]);
    tools.add(row[3]);
    if (shaText(row[5]) !== row[4]) throw new NarrativeFault('capability-mismatch');
  }
}

/**
 * Prepares narrative input per P0-P4. Throws NarrativeFault with the selected phase code; any other
 * thrown value is an unexpected invariant failure for the public wrapper.
 */
export function prepareValidated(input: unknown): PreparedContext {
  // P0: exact envelope, aggregate raw budget.
  const shell = readRecordShell(input, REQUIRED_KEYS, OPTIONAL_KEYS, 'invalid-capture');
  const budget: Budget = { remaining: MAX_RAW_INPUT_BYTES - recordFramingBytes(shell) };
  const capture = (key: string): Plain => captureField(shell, key, budget, 'invalid-capture', 'limit-exceeded');

  // P1: base in contract order (pin has its own 512 B cap, invalid-capture), then parsePrepareBase.
  const rawBase: { [key: string]: Plain } = {
    scope: capture('scope'),
    reservedSceneId: capture('reservedSceneId'),
    view: capture('view'),
    grants: capture('grants'),
    stageId: capture('stageId'),
    inputDigest: capture('inputDigest'),
    profileRef: capture('profileRef'),
    policyRef: capture('policyRef'),
    releasePin: captureField(shell, 'releasePin', budget, 'invalid-capture', 'invalid-capture', {
      bytes: MAX_PIN_RAW_BYTES,
      code: 'invalid-capture',
    }),
  };
  const base = parsePrepareBase(rawBase);

  const policy = parsePolicy(
    captureField(shell, 'inventionPolicy', budget, 'invalid-capture', 'limit-exceeded', {
      bytes: MAX_POLICY_RAW_BYTES,
      code: 'invalid-capture',
    }),
  );
  const direction: Direction = parseDirection(
    captureField(shell, 'direction', budget, 'invalid-capture', 'limit-exceeded', {
      bytes: MAX_DIRECTION_RAW_BYTES,
      code: 'limit-exceeded',
    }),
  );
  // An absent purpose/orientation is missing material, reported only at P3; a present value is parsed now.
  const purposeParsed = Object.hasOwn(shell, 'purpose') ? parsePurpose(capture('purpose')) : undefined;
  const orientation = Object.hasOwn(shell, 'orientation') ? parseOrientation(capture('orientation')) : undefined;
  checkPolicyConsistency(policy, base, purposeParsed?.purpose);

  // P2: projections (parse each in supplied order, then validate/register every one), then release.
  const rawProjections = capture('projections');
  if (!Array.isArray(rawProjections)) throw new NarrativeFault('invalid-capture');
  if (rawProjections.length > 8) throw new NarrativeFault('limit-exceeded');
  const projections: Projection[] = rawProjections.map((row) => parseProjection(row, 'initial'));
  const registry = registerInitialProjections(projections, {
    scope: base.scope,
    view: base.view,
    grants: base.grants,
  });
  const release = resolveRelease(base.releasePin);

  // P3: missing material, then descriptors.
  if (
    purposeParsed === undefined ||
    orientation === undefined ||
    purposeParsed.missingMaterial
  ) {
    throw new NarrativeFault('missing-material');
  }
  const purpose = purposeParsed.purpose;

  const rawDescriptors = captureField(shell, 'eligibleDescriptors', budget, 'capability-mismatch', 'limit-exceeded');
  if (!Array.isArray(rawDescriptors)) throw new NarrativeFault('capability-mismatch');
  if (rawDescriptors.length > MAX_DESCRIPTORS) throw new NarrativeFault('limit-exceeded');
  const descriptors: Descriptor[] = rawDescriptors.map((row) => parseDescriptor(row));
  checkDescriptors(descriptors);
  const eligible = [...descriptors].sort((left, right) => compareAscii(left[0], right[0]));

  // Selection follows the fixed allowlist order; unknown valid IDs live only in the private commitment.
  const selected: Descriptor[] = [];
  for (const id of ALLOWLIST) {
    const found = eligible.find((descriptor) => descriptor[0] === id);
    if (found !== undefined) selected.push(found);
  }
  const selectedRefs: DescriptorRef[] = selected.map((d) => [d[0], d[1], d[2], d[3], d[4]]);

  // P4: mandatory guide, visible pack, greedy sources, private commitment.
  const instructions = instructionRows(release, purpose);
  const capabilityGuidance = selected.map((d): readonly [string, string] => [d[3], d[5]]);
  if (serializedBytes([instructions, capabilityGuidance]) > MAX_GUIDE_BYTES) {
    throw new NarrativeFault('limit-exceeded');
  }
  const policyText: PolicyText = [
    'storyteller.invention.v1',
    DOMAINS.map((domain, index): readonly [string, InventionPermission] => [
      domain,
      policy[5][index] as InventionPermission,
    ]),
    POLICY_GUIDE,
  ];
  const sources: (readonly [string, Projection[2], Projection[3], Projection[5], string])[] = [];
  const visible: VisiblePack = [
    'storyteller.pack.v1',
    instructions,
    capabilityGuidance,
    policyText,
    direction,
    purposeText(purpose),
    orientation,
    sources,
  ];
  if (serializedBytes(visible) > MAX_VISIBLE_BYTES) throw new NarrativeFault('limit-exceeded');

  const aliasMap: (readonly [string, UUID])[] = [];
  const presentedByAlias = new Map<string, Projection>();
  for (const projection of presentableProjections(projections)) {
    if (sources.length >= MAX_ALIASES) throw new NarrativeFault('limit-exceeded');
    const alias = `s${sources.length + 1}`;
    sources.push([alias, projection[2], projection[3], projection[5], projection[6]]);
    if (serializedBytes(visible) > MAX_VISIBLE_BYTES) {
      sources.pop();
      if (projection[0]) throw new NarrativeFault('limit-exceeded'); // required cannot fit
      continue; // optional skipped: no alias consumed
    }
    aliasMap.push([alias, projection[1][0]]);
    presentedByAlias.set(alias, projection);
  }

  const tuple = [
    'storyteller.prepare.v1',
    base.scope,
    base.reservedSceneId,
    base.view,
    base.grants,
    base.stageId,
    base.inputDigest,
    base.profileRef,
    base.policyRef,
    release.pin,
    policy,
    direction,
    purpose,
    orientation,
    eligible,
    projections,
    visible,
    aliasMap,
    selectedRefs,
  ];
  const commitment = encodeTuple(tuple, MAX_PREPARE_BYTES);

  const prepared: PreparedNarrative = {
    visiblePack: visible,
    commitment,
    presentedAliasMap: aliasMap,
    selectedDescriptorRefs: selectedRefs,
  };
  const prepareInput: PrepareInput = {
    scope: base.scope,
    reservedSceneId: base.reservedSceneId,
    view: base.view,
    grants: base.grants,
    stageId: base.stageId,
    inputDigest: base.inputDigest,
    profileRef: base.profileRef,
    policyRef: base.policyRef,
    releasePin: release.pin,
    inventionPolicy: policy,
    direction,
    purpose,
    orientation,
    projections,
    eligibleDescriptors: eligible,
  };
  return { input: prepareInput, prepared, registry, presentedByAlias };
}

/** Public wrapper: known faults become a refusal, anything unexpected fails closed as invalid-content. */
export function prepareNarrative(input: unknown): PrepareResult {
  try {
    const context = prepareValidated(input);
    return { status: 'prepared', value: structuredClone(context.prepared) };
  } catch (error) {
    if (error instanceof NarrativeFault) return { status: 'refused', code: error.code };
    return { status: 'refused', code: 'invalid-content' };
  }
}
