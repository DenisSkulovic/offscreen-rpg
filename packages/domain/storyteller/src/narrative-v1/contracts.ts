// Local narrative-v1 DTOs, fixed tuple projections and detached phase parsers.
//
// Authority: NARRATIVE-V1 §2/§4, NARRATIVE-MISSIONS §5 and the ST-E1 CONSTRUCTION §1.1/§1.2.1.
// Parsers receive already-captured `Plain` data (never caller objects), validate shape with strict
// Zod schemas, then apply upper bounds as explicit steps. Schema issue order never selects a code:
// every parser maps a failed shape to the single code assigned in the CONSTRUCTION parser table.
// Nothing here reads a caller object, imports legacy/domain code or exports a whole-envelope parser.

import { z } from 'zod';

// ---------------------------------------------------------------------------------------------
// Refusal codes, faults and plain data
// ---------------------------------------------------------------------------------------------

export type RefusalCode =
  | 'invalid-capture'
  | 'unknown-release'
  | 'invalid-content'
  | 'missing-material'
  | 'limit-exceeded'
  | 'capability-mismatch'
  | 'delivery-mismatch'
  | 'non-success'
  | 'malformed-proposal'
  | 'evidence-mismatch'
  | 'selection-mismatch';

/** Controlled internal refusal; public functions convert it to `{status:'refused',code}`. */
export class NarrativeFault extends Error {
  readonly code: RefusalCode;

  constructor(code: RefusalCode) {
    super(code);
    this.name = 'NarrativeFault';
    this.code = code;
  }
}

export type Plain = null | boolean | number | string | Plain[] | { [key: string]: Plain };
export type Shell = Readonly<Record<string, unknown>>;
export type Budget = { remaining: number };

// ---------------------------------------------------------------------------------------------
// Scalar and tuple aliases (NARRATIVE-V1 §2). Validated strings/numbers, not runtime constructors.
// ---------------------------------------------------------------------------------------------

export type UUID = string;
export type Sha256 = string;
export type AssetId =
  | 'constitution.v1'
  | 'opening.v1'
  | 'continuation.v1'
  | 'continuity.v1'
  | 'offers.v1'
  | 'sparse-knowledge.v1';

export type F = readonly [id: UUID, digest: Sha256];
export type S = readonly [owner: string, campaign: UUID, operation: UUID, mission: UUID];
export type R = readonly [library: UUID, root: UUID, digest: Sha256, 'library.root.v1'];
export type V = readonly [R, F];
export type D = readonly [storageScope: UUID, document: UUID, revision: Sha256, generation: number];
export type G = readonly [
  attachment: UUID,
  release: UUID,
  releaseEpoch: number,
  grant: UUID,
  grantEpoch: number,
];
export type H = readonly [V, attachment: UUID, memberVersion: UUID];
export type A = readonly [stage: UUID, artifact: UUID, version: UUID];
export type EvidenceRelation = 'supports' | 'attributed-report' | 'inspiration';
export type ProjectionId = 'markdown.v1' | 'passage-text.v1';
export type E = readonly [
  H,
  relation: EvidenceRelation,
  projection: ProjectionId,
  offset: number,
  actualLength: number,
  consultation: UUID,
  sliceSha256: Sha256,
];
export type AssetPin = readonly [id: string, revision: number, sha: Sha256];

export type InventionPermission = 'reference-only' | 'compatible-additions' | 'broad-invention';
export type Matrix = readonly [
  charactersAndAgents: InventionPermission,
  placesAndRoutes: InventionPermission,
  groupsAndInstitutions: InventionPermission,
  worldElements: InventionPermission,
  historyAndCosmology: InventionPermission,
];
export type CustomWorldSource = readonly ['custom-world', setup: D, ceiling: Matrix];
export type MountedWorldSource = readonly [
  'mounted-world',
  attachment: UUID,
  release: UUID,
  root: R,
  ceiling: Matrix,
];
export type WorldSources = readonly [CustomWorldSource] | readonly MountedWorldSource[];
export type StartCeiling = readonly [start: D, ceiling: Matrix];
export type P = readonly [
  'storyteller.invention.v1',
  settings: D,
  worldSources: WorldSources,
  start: StartCeiling | null,
  requested: Matrix,
  effective: Matrix,
];

export type Role =
  | 'lore'
  | 'identity'
  | 'relationship'
  | 'narrative-thread'
  | 'private-possibility'
  | 'world-reference'
  | 'rule-reference'
  | 'premise'
  | 'creative-guidance'
  | 'orientation'
  | 'source-passage';
export type Authority = 'canon' | 'attributed' | 'noncanonical' | 'source';
export type ReferencePurpose = 'world' | 'rule';
export type TimeLabel = 'current' | 'historical';

export type ReleasePin = readonly [family: 'offscreen.storyteller', release: number, manifestSha: Sha256];
export type ReleaseLookupPin = readonly [family: string, release: number, manifestSha: Sha256];
export type Asset = readonly [id: AssetId, revision: number, digest: Sha256, text: string];
export type NarrativeRelease = { pin: ReleasePin; assets: readonly Asset[] };
export type Commitment = { canonical: string; digest: Sha256 };

export type ConsultRecord = readonly [
  UUID,
  S,
  H,
  ProjectionId,
  number,
  number,
  Sha256,
  readonly G[],
];
export type Projection = readonly [
  required: boolean,
  record: ConsultRecord,
  role: Role,
  authority: Authority,
  purpose: ReferencePurpose | null,
  timeLabel: TimeLabel,
  text: string,
];
export type Descriptor = readonly [string, number, Sha256, string, Sha256, string];
export type DescriptorRef = readonly [string, number, Sha256, string, Sha256];

export type Initiative = 'responsive' | 'occasional' | 'directed';
export type Direction = readonly [
  toneThemes: string,
  activityEmphasis: string,
  dramaticRhythm: string,
  initiative: Initiative,
  surpriseCharacter: string,
  campaignDirection: string,
  inventionGuidance: string,
  riskGuidance: string,
  avoid: readonly string[],
];
export type Purpose =
  | readonly ['opening-prompt', text: string]
  | readonly ['opening-prepared', premise: D, text: string]
  | readonly [
      'continuation',
      baseSequence: number,
      baseSceneId: UUID,
      baseOfferId: UUID,
      choiceId: UUID,
      passage: D,
      title: string,
      paragraphs: readonly string[],
      label: string,
      intent: string,
      descriptionOrNull: string | null,
    ];

export type PolicyText = readonly [
  'storyteller.invention.v1',
  readonly (readonly [domain: string, permission: InventionPermission])[],
  policyGuide: string,
];
export type PurposeText =
  | readonly ['opening-prompt', string]
  | readonly ['opening-prepared', string]
  | readonly [
      'continuation',
      string,
      readonly string[],
      string,
      string,
      string | null,
    ];

export type PrepareInput = {
  scope: S;
  reservedSceneId: UUID;
  view: V;
  grants: readonly G[];
  stageId: UUID;
  inputDigest: Sha256;
  profileRef: D;
  policyRef: D;
  releasePin: ReleasePin;
  inventionPolicy: P;
  direction: Direction;
  purpose: Purpose;
  orientation: string;
  projections: readonly Projection[];
  eligibleDescriptors: readonly Descriptor[];
};
export type PrepareBase = Omit<
  PrepareInput,
  | 'releasePin'
  | 'inventionPolicy'
  | 'direction'
  | 'purpose'
  | 'orientation'
  | 'projections'
  | 'eligibleDescriptors'
> & { releasePin: ReleaseLookupPin };

export type VisiblePack = readonly [
  'storyteller.pack.v1',
  readonly (readonly [AssetId, string])[],
  readonly (readonly [string, string])[],
  PolicyText,
  Direction,
  PurposeText,
  string,
  readonly (readonly [string, Role, Authority, TimeLabel, string])[],
];
export type PreparedNarrative = {
  visiblePack: VisiblePack;
  commitment: Commitment;
  presentedAliasMap: readonly (readonly [string, UUID])[];
  selectedDescriptorRefs: readonly DescriptorRef[];
};

export type WriterCandidateV1 = {
  scene: {
    title: string;
    paragraphs: readonly string[];
    prompt: string;
    choices: readonly { localKey: string; label: string; intent: string; description?: string }[];
  };
  evidence: readonly { alias: string; relation: EvidenceRelation }[];
  selectedCandidates: readonly string[];
};

export type TerminalDelivery =
  | { status: 'completed'; prepareDigest: Sha256; deliveryId: UUID; candidate: WriterCandidateV1 }
  | {
      status: 'denied' | 'failed' | 'limit-reached' | 'uncertain';
      prepareDigest: Sha256;
      deliveryId: UUID;
    };

export type Provenance = E | readonly ['reserved-scene.v1', UUID];
export type ActiveArtifact = readonly [
  A,
  'candidate' | 'scratch',
  'story' | 'none',
  string | null,
  UUID | null,
  D,
  Role | null,
  Authority | null,
  readonly Provenance[],
];
export type StageSnapshot = {
  stageId: UUID;
  fence: number;
  state: 'open' | 'sealed' | 'adopted' | 'abandoned';
  pending: boolean;
  activeArtifacts: readonly ActiveArtifact[];
};
export type TerminalObservations = {
  prepareDigest: Sha256;
  deliveryId: UUID;
  scope: S;
  view: V;
  grants: readonly G[];
  stageId: UUID;
  stage: StageSnapshot;
  laterSources: readonly (readonly [alias: string, projection: Projection, descriptor: DescriptorRef])[];
  artifactAliases: readonly (readonly [alias: string, artifact: A, descriptor: DescriptorRef])[];
};
export type ObservationBase = Pick<TerminalObservations, 'scope' | 'view' | 'grants' | 'stageId'>;

export type ValidatedNarrativeBody = {
  scope: S;
  view: V;
  grants: readonly G[];
  reservedSceneId: UUID;
  stageId: UUID;
  fence: number;
  inputDigest: Sha256;
  prepareDigest: Sha256;
  deliveryId: UUID;
  scene: WriterCandidateV1['scene'];
  selectedArtifacts: readonly A[];
  evidence: readonly E[];
  commitment: Commitment;
};

export type Refused = { status: 'refused'; code: RefusalCode };
export type ReleaseResult = { status: 'resolved'; value: NarrativeRelease } | Refused;
export type PrepareResult = { status: 'prepared'; value: PreparedNarrative } | Refused;
export type InterpretResult = { status: 'candidate'; value: ValidatedNarrativeBody } | Refused;

// ---------------------------------------------------------------------------------------------
// Fixed limits owned by the parsers (NARRATIVE-V1 §2/§3/§4, NARRATIVE-MISSIONS §5)
// ---------------------------------------------------------------------------------------------

const MAX_GRANTS = 4;
const MAX_OWNER_BYTES = 256;
const MAX_GRANT_EPOCH = 2 ** 31 - 1;
const MAX_PIN_FAMILY_BYTES = 96;
const MAX_PIN_BYTES = 512;
const MAX_POLICY_BYTES = 4 * 1024;
const MAX_DIRECTION_BYTES = 4 * 1024;
const MAX_DIRECTION_TEXT_BYTES = 1024;
const MAX_AVOID_ROWS = 8;
const MAX_AVOID_BYTES = 240;
const MAX_PREMISE_BYTES = 16 * 1024;
const MAX_ORIENTATION_BYTES = 4 * 1024;
const MAX_PROJECTION_RECORD_LENGTH = 4096;
const MAX_INITIAL_PROJECTION_BYTES = 2 * 1024;
const MAX_LATE_PROJECTION_BYTES = 16 * 1024;
const MAX_LATE_SOURCES = 32;
// Continuation purpose caps capture prior authority text (CONSTRUCTION §3), not candidate limits.
const MAX_PRIOR_TITLE_BYTES = 200;
const MAX_PRIOR_PARAGRAPHS = 64;
const MAX_PRIOR_PARAGRAPH_BYTES = 4 * 1024;
const MAX_PRIOR_PARAGRAPHS_BYTES = 64 * 1024;
const MAX_CHOICE_LABEL_SCALARS = 500;
const MAX_CHOICE_INTENT_SCALARS = 2000;
const MAX_CHOICE_DESCRIPTION_SCALARS = 2000;
const MAX_DESCRIPTOR_GUIDANCE_BYTES = 1024;
const MAX_COMMITMENT_BYTES = 256 * 1024;
const MAX_ACTIVE_ARTIFACTS = 16;
const MAX_ARTIFACT_ALIASES = 32;
const MAX_PROVENANCE_ENTRIES = 32;
const MAX_TITLE_BYTES = 200;
const MAX_TITLE_SCALARS = 160;
const MAX_PARAGRAPHS = 12;
const MAX_PARAGRAPH_BYTES = 2 * 1024;
const MAX_PARAGRAPHS_BYTES = 12 * 1024;
const MAX_PROMPT_SCALARS = 500;
const MAX_CHOICES = 6;
const MAX_LABEL_SCALARS = 120;
const MAX_INTENT_SCALARS = 500;
const MAX_DESCRIPTION_SCALARS = 500;
const MAX_CANDIDATE_EVIDENCE = 8;
const MAX_CANDIDATE_SELECTIONS = 4;

// ---------------------------------------------------------------------------------------------
// Scalar predicates and shared schemas
// ---------------------------------------------------------------------------------------------

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const SHA_PATTERN = /^[0-9a-f]{64}$/;
const DESCRIPTOR_ID_PATTERN = /^[a-z][a-z0-9.-]{0,95}$/;
const TOOL_NAME_PATTERN = /^[a-z][a-z0-9_]{0,63}$/;
const LOCAL_KEY_PATTERN = /^[a-z][a-z0-9_-]{0,31}$/;
// Aliases are ASCII s1..s32 / a1..a32 (CONSTRUCTION §4).
const SOURCE_ALIAS_PATTERN = /^s(?:[1-9]|[12][0-9]|3[0-2])$/;
const ARTIFACT_ALIAS_PATTERN = /^a(?:[1-9]|[12][0-9]|3[0-2])$/;
// A high surrogate without a following low one, or a low surrogate without a preceding high one.
const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function isScalarText(text: string): boolean {
  return !LONE_SURROGATE_PATTERN.test(text);
}

function isNonblank(text: string): boolean {
  return text.trim().length > 0;
}

function utf8Bytes(text: string): number {
  return Buffer.byteLength(text, 'utf8');
}

/** Unicode scalar count of a well-formed string (each surrogate pair counts once). */
function scalarCount(text: string): number {
  let count = 0;
  for (let index = 0; index < text.length; index += 1) {
    const unit = text.charCodeAt(index);
    if (unit < 0xdc00 || unit > 0xdfff) count += 1;
  }
  return count;
}

function isSafeInteger(value: number): boolean {
  return Number.isSafeInteger(value) && !Object.is(value, -0);
}

const scalarText = z.string().refine(isScalarText);
const nonblankText = scalarText.refine(isNonblank);
const uuid = z.string().regex(UUID_PATTERN);
const sha = z.string().regex(SHA_PATTERN);
const nonNegativeInteger = z.number().refine((value) => isSafeInteger(value) && value >= 0);
const positiveInteger = z.number().refine((value) => isSafeInteger(value) && value >= 1);
const grantEpoch = z
  .number()
  .refine((value) => isSafeInteger(value) && value >= 1 && value <= MAX_GRANT_EPOCH);
// Owner ID bounds are identity validity (shape), not a work budget.
const ownerId = nonblankText.refine((value) => utf8Bytes(value) <= MAX_OWNER_BYTES);

const sourceAliasSchema = z.string().regex(SOURCE_ALIAS_PATTERN);
const artifactAliasSchema = z.string().regex(ARTIFACT_ALIAS_PATTERN);
const scopeSchema = z.tuple([ownerId, uuid, uuid, uuid]);
const rootSchema = z.tuple([uuid, uuid, sha, z.literal('library.root.v1')]);
const fileRefSchema = z.tuple([uuid, sha]);
const viewSchema = z.tuple([rootSchema, fileRefSchema]);
const documentSchema = z.tuple([uuid, uuid, sha, positiveInteger]);
const grantSchema = z.tuple([uuid, uuid, grantEpoch, uuid, grantEpoch]);
const artifactSchema = z.tuple([uuid, uuid, uuid]);
const memberHandleSchema = z.tuple([viewSchema, uuid, uuid]);
const projectionIdSchema = z.enum(['markdown.v1', 'passage-text.v1']);
const relationSchema = z.enum(['supports', 'attributed-report', 'inspiration']);
const roleSchema = z.enum([
  'lore',
  'identity',
  'relationship',
  'narrative-thread',
  'private-possibility',
  'world-reference',
  'rule-reference',
  'premise',
  'creative-guidance',
  'orientation',
  'source-passage',
]);
const authoritySchema = z.enum(['canon', 'attributed', 'noncanonical', 'source']);

function hasSafeRange(offset: number, length: number): boolean {
  return Number.isSafeInteger(offset + length);
}

// Exact E tuple: nonnegative offset, positive actual length <=4096, offset+length safe.
const recordLengthSchema = z
  .number()
  .refine(
    (value) => isSafeInteger(value) && value >= 1 && value <= MAX_PROJECTION_RECORD_LENGTH,
  );
const evidenceSchema = z
  .tuple([
    memberHandleSchema,
    relationSchema,
    projectionIdSchema,
    nonNegativeInteger,
    recordLengthSchema,
    uuid,
    sha,
  ])
  .refine((row) => hasSafeRange(row[3], row[4]));
const reservedSceneProvenanceSchema = z.tuple([z.literal('reserved-scene.v1'), uuid]);

/** Grants sorted by exact ASCII attachment ID and unique; UUIDs are lowercase ASCII, so `<` is exact. */
function isSortedUniqueGrants(grants: readonly (readonly [string, ...unknown[]])[]): boolean {
  for (let index = 1; index < grants.length; index += 1) {
    const previous = grants[index - 1];
    const current = grants[index];
    if (previous === undefined || current === undefined || !(previous[0] < current[0])) return false;
  }
  return true;
}

const grantListSchema = z.array(grantSchema).refine(isSortedUniqueGrants);

// ---------------------------------------------------------------------------------------------
// Local mechanics shared by the parsers
// ---------------------------------------------------------------------------------------------

/** Runs a strict schema and maps any failure to the parser's assigned code, never to issue order. */
function shape<Schema extends z.ZodType>(
  schema: Schema,
  value: unknown,
  code: RefusalCode,
): z.output<Schema> {
  const result = schema.safeParse(value);
  if (!result.success) throw new NarrativeFault(code);
  return result.data;
}

/** Exact own-key record over captured Plain data: all required keys, only known optional keys. */
function exactRecord(
  value: Plain | undefined,
  required: readonly string[],
  optional: readonly string[],
  code: RefusalCode,
): { readonly [key: string]: Plain } {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new NarrativeFault(code);
  }
  for (const key of Object.keys(value)) {
    if (!required.includes(key) && !optional.includes(key)) throw new NarrativeFault(code);
  }
  for (const key of required) {
    if (!Object.hasOwn(value, key)) throw new NarrativeFault(code);
  }
  return value;
}

/** Exact-arity array over captured Plain data; element shapes are checked by the caller in order. */
function exactArray(
  value: Plain | undefined,
  length: number,
  code: RefusalCode,
): readonly (Plain | undefined)[] {
  if (!Array.isArray(value) || value.length !== length) throw new NarrativeFault(code);
  return value;
}

/** A collection's outer shape and maximum count are decided before any row schema runs. */
function boundedRows(
  value: Plain | undefined,
  maxRows: number,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
): readonly Plain[] {
  if (!Array.isArray(value)) throw new NarrativeFault(shapeCode);
  if (value.length > maxRows) throw new NarrativeFault(limitCode);
  return value;
}

function limitBytes(text: string, maxBytes: number, code: RefusalCode): void {
  if (utf8Bytes(text) > maxBytes) throw new NarrativeFault(code);
}

function limitScalars(text: string, maxScalars: number, code: RefusalCode): void {
  if (scalarCount(text) > maxScalars) throw new NarrativeFault(code);
}

/** Compact JSON size of a freshly validated tuple of scalars/arrays/null only. */
function serializedBytes(validated: unknown): number {
  return utf8Bytes(JSON.stringify(validated));
}

// ---------------------------------------------------------------------------------------------
// L1: release lookup pin
// ---------------------------------------------------------------------------------------------

const lookupPinSchema = z.tuple([nonblankText, positiveInteger, sha]);

/** Lookup syntax only; whether the family/revision/digest is known is the lookup's decision. */
export function parseReleaseLookupPin(v: Plain): ReleaseLookupPin {
  const code: RefusalCode = 'invalid-capture';
  const pin = shape(lookupPinSchema, v, code);
  if (utf8Bytes(pin[0]) > MAX_PIN_FAMILY_BYTES || serializedBytes(pin) > MAX_PIN_BYTES) {
    throw new NarrativeFault(code);
  }
  return pin;
}

// ---------------------------------------------------------------------------------------------
// P1: prepare base, invention policy, direction
// ---------------------------------------------------------------------------------------------

const PREPARE_BASE_KEYS = [
  'scope',
  'reservedSceneId',
  'view',
  'grants',
  'stageId',
  'inputDigest',
  'profileRef',
  'policyRef',
  'releasePin',
] as const;

/** Count (limit) is decided before any grant row is parsed; rows then fix order/uniqueness. */
function parseGrantsCountFirst(
  value: Plain | undefined,
  shapeCode: RefusalCode,
  limitCode: RefusalCode,
): readonly G[] {
  const rows = boundedRows(value, MAX_GRANTS, shapeCode, limitCode);
  return shape(grantListSchema, rows, shapeCode);
}

/** Fields are validated in listed contract order, each fully before the next. */
export function parsePrepareBase(v: Plain): PrepareBase {
  const shapeCode: RefusalCode = 'invalid-capture';
  const limitCode: RefusalCode = 'limit-exceeded';
  const record = exactRecord(v, PREPARE_BASE_KEYS, [], shapeCode);

  const scope = shape(scopeSchema, record['scope'], shapeCode);
  const reservedSceneId = shape(uuid, record['reservedSceneId'], shapeCode);
  const view = shape(viewSchema, record['view'], shapeCode);
  const grants = parseGrantsCountFirst(record['grants'], shapeCode, limitCode);
  const stageId = shape(uuid, record['stageId'], shapeCode);
  const inputDigest = shape(sha, record['inputDigest'], shapeCode);
  const profileRef = shape(documentSchema, record['profileRef'], shapeCode);
  const policyRef = shape(documentSchema, record['policyRef'], shapeCode);
  // The pin's syntax and 512 B cap are both invalid-capture, never limit-exceeded.
  const releasePin = parseReleaseLookupPin(record['releasePin'] as Plain);

  return { scope, reservedSceneId, view, grants, stageId, inputDigest, profileRef, policyRef, releasePin };
}

const matrixSchema = z.tuple([
  z.enum(['reference-only', 'compatible-additions', 'broad-invention']),
  z.enum(['reference-only', 'compatible-additions', 'broad-invention']),
  z.enum(['reference-only', 'compatible-additions', 'broad-invention']),
  z.enum(['reference-only', 'compatible-additions', 'broad-invention']),
  z.enum(['reference-only', 'compatible-additions', 'broad-invention']),
]);
const customWorldSchema = z.tuple([z.literal('custom-world'), documentSchema, matrixSchema]);
const mountedWorldSchema = z.tuple([
  z.literal('mounted-world'),
  uuid,
  uuid,
  rootSchema,
  matrixSchema,
]);
const startCeilingSchema = z.tuple([documentSchema, matrixSchema]);
const policySchema = z.tuple([
  z.literal('storyteller.invention.v1'),
  documentSchema,
  z.union([z.tuple([customWorldSchema]), z.array(mountedWorldSchema)]),
  z.union([z.null(), startCeilingSchema]),
  matrixSchema,
  matrixSchema,
]);

function sameMatrix(left: Matrix, right: Matrix): boolean {
  return left.every((permission, index) => permission === right[index]);
}

/**
 * Mounted worlds: 1..4, sorted by attachment UUID, unique, and (local E1) identical ceilings.
 * A custom world is exactly one source and never mixes with mounted ones (the union enforces it).
 * Matching grants/start and the effective-matrix minimum belong to prepare.ts, not this parser.
 */
function isSupportedWorldSources(worldSources: WorldSources): boolean {
  const first = worldSources[0];
  if (first === undefined) return false;
  if (first[0] === 'custom-world') return worldSources.length === 1;

  const mounted = worldSources as readonly MountedWorldSource[];
  if (mounted.length > MAX_GRANTS) return false;
  if (!isSortedUniqueGrants(mounted.map((source) => [source[1]] as const))) return false;
  return mounted.every((source) => sameMatrix(source[4], first[4] as Matrix));
}

/** Every P failure, shape or size, is invalid-capture. */
export function parsePolicy(v: Plain): P {
  const code: RefusalCode = 'invalid-capture';
  const policy = shape(policySchema, v, code);
  if (!isSupportedWorldSources(policy[2])) throw new NarrativeFault(code);
  if (serializedBytes(policy) > MAX_POLICY_BYTES) throw new NarrativeFault(code);
  return policy;
}

const initiativeSchema = z.enum(['responsive', 'occasional', 'directed']);

/** Sequential per field: text shape, then that text's byte cap; `avoid` count precedes its rows. */
export function parseDirection(v: Plain): Direction {
  const shapeCode: RefusalCode = 'invalid-capture';
  const limitCode: RefusalCode = 'limit-exceeded';
  const fields = exactArray(v, 9, shapeCode);

  const requiredText = (value: Plain | undefined): string => {
    const text = shape(nonblankText, value, shapeCode);
    limitBytes(text, MAX_DIRECTION_TEXT_BYTES, limitCode);
    return text;
  };
  // campaignDirection, inventionGuidance and riskGuidance may be explicitly empty.
  const optionalText = (value: Plain | undefined): string => {
    const text = shape(scalarText, value, shapeCode);
    limitBytes(text, MAX_DIRECTION_TEXT_BYTES, limitCode);
    return text;
  };

  const toneThemes = requiredText(fields[0]);
  const activityEmphasis = requiredText(fields[1]);
  const dramaticRhythm = requiredText(fields[2]);
  const initiative = shape(initiativeSchema, fields[3], shapeCode);
  const surpriseCharacter = requiredText(fields[4]);
  const campaignDirection = optionalText(fields[5]);
  const inventionGuidance = optionalText(fields[6]);
  const riskGuidance = optionalText(fields[7]);

  const avoid: string[] = [];
  for (const row of boundedRows(fields[8], MAX_AVOID_ROWS, shapeCode, limitCode)) {
    const text = shape(nonblankText, row, shapeCode);
    limitBytes(text, MAX_AVOID_BYTES, limitCode);
    avoid.push(text);
  }

  const direction: Direction = [
    toneThemes,
    activityEmphasis,
    dramaticRhythm,
    initiative,
    surpriseCharacter,
    campaignDirection,
    inventionGuidance,
    riskGuidance,
    avoid,
  ];
  if (serializedBytes(direction) > MAX_DIRECTION_BYTES) throw new NarrativeFault(limitCode);
  return direction;
}

// ---------------------------------------------------------------------------------------------
// P1: purpose and orientation
// ---------------------------------------------------------------------------------------------

const openingPromptSchema = z.tuple([z.literal('opening-prompt'), scalarText]);
const openingPreparedSchema = z.tuple([z.literal('opening-prepared'), documentSchema, scalarText]);
const continuationSchema = z.tuple([
  z.literal('continuation'),
  positiveInteger,
  uuid,
  uuid,
  uuid,
  documentSchema,
  scalarText,
  z.array(scalarText),
  scalarText,
  scalarText,
  z.union([z.null(), scalarText]),
]);

/** Mandatory continuation text is blank, or its paragraph list is empty or holds a blank paragraph. */
function continuationMissingMaterial(purpose: Extract<Purpose, { 0: 'continuation' }>): boolean {
  const [, , , , , , title, paragraphs, label, intent] = purpose;
  return (
    !isNonblank(title) ||
    paragraphs.length === 0 ||
    !paragraphs.every(isNonblank) ||
    !isNonblank(label) ||
    !isNonblank(intent)
  );
}

/**
 * Identity/type/arity failures are invalid-capture; upper bounds are limit-exceeded and are checked
 * before blank mandatory material is reported (blank material is a flag, not a shape failure).
 * Continuation caps are CONSTRUCTION §3: title 1..200 B, paragraphs 1..64 of <=4 KiB / 64 KiB combined,
 * label <=500 and intent/description <=2000 scalars. They are not the WriterCandidateV1 limits.
 */
export function parsePurpose(v: Plain): { purpose: Purpose; missingMaterial: boolean } {
  const shapeCode: RefusalCode = 'invalid-capture';
  const limitCode: RefusalCode = 'limit-exceeded';
  const tag = Array.isArray(v) ? v[0] : undefined;

  if (tag === 'opening-prompt') {
    const purpose = shape(openingPromptSchema, v, shapeCode);
    limitBytes(purpose[1], MAX_PREMISE_BYTES, limitCode);
    return { purpose, missingMaterial: !isNonblank(purpose[1]) };
  }

  if (tag === 'opening-prepared') {
    const purpose = shape(openingPreparedSchema, v, shapeCode);
    limitBytes(purpose[2], MAX_PREMISE_BYTES, limitCode);
    return { purpose, missingMaterial: !isNonblank(purpose[2]) };
  }

  if (tag === 'continuation') {
    const purpose = shape(continuationSchema, v, shapeCode);
    const [, , , , , , title, paragraphs, label, intent, description] = purpose;
    limitBytes(title, MAX_PRIOR_TITLE_BYTES, limitCode);
    if (paragraphs.length > MAX_PRIOR_PARAGRAPHS) throw new NarrativeFault(limitCode);
    let paragraphBytes = 0;
    for (const paragraph of paragraphs) {
      limitBytes(paragraph, MAX_PRIOR_PARAGRAPH_BYTES, limitCode);
      paragraphBytes += utf8Bytes(paragraph);
    }
    if (paragraphBytes > MAX_PRIOR_PARAGRAPHS_BYTES) throw new NarrativeFault(limitCode);
    limitScalars(label, MAX_CHOICE_LABEL_SCALARS, limitCode);
    limitScalars(intent, MAX_CHOICE_INTENT_SCALARS, limitCode);
    if (description !== null) {
      limitScalars(description, MAX_CHOICE_DESCRIPTION_SCALARS, limitCode);
    }
    return { purpose, missingMaterial: continuationMissingMaterial(purpose) };
  }

  // Unknown tag, non-array or missing nullable slot: a present-but-wrong value is not absence.
  throw new NarrativeFault(shapeCode);
}

/** Explicit empty orientation is valid; wrong type or malformed Unicode is a shape failure. */
export function parseOrientation(v: Plain): string {
  const orientation = shape(scalarText, v, 'invalid-capture');
  limitBytes(orientation, MAX_ORIENTATION_BYTES, 'limit-exceeded');
  return orientation;
}

// ---------------------------------------------------------------------------------------------
// P2/I4: projections
// ---------------------------------------------------------------------------------------------

/** Exact D02 role/authority/purpose combinations (NARRATIVE-V1 §1.1). */
function isRoleCombination(role: Role, authority: Authority, purpose: ReferencePurpose | null): boolean {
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

const consultRecordSchema = z
  .tuple([
    uuid,
    scopeSchema,
    memberHandleSchema,
    projectionIdSchema,
    nonNegativeInteger,
    recordLengthSchema,
    sha,
    grantListSchema,
  ])
  .refine((row) => hasSafeRange(row[4], row[5]));

const projectionSchema = z
  .tuple([
    z.boolean(),
    consultRecordSchema,
    roleSchema,
    authoritySchema,
    z.union([z.null(), z.enum(['world', 'rule'])]),
    z.enum(['current', 'historical']),
    scalarText,
  ])
  .refine(
    (row) =>
      isRoleCombination(row[2], row[3], row[4]) &&
      // Source passages use passage-text.v1; every other role uses markdown.v1.
      row[1][3] === (row[2] === 'source-passage' ? 'passage-text.v1' : 'markdown.v1'),
  );

/** Upper bounds of a shape-valid projection; initial and late rows have different byte ceilings. */
function checkProjectionBounds(projection: Projection, phase: 'initial' | 'late'): void {
  const text = projection[6];
  limitBytes(
    text,
    phase === 'initial' ? MAX_INITIAL_PROJECTION_BYTES : MAX_LATE_PROJECTION_BYTES,
    'limit-exceeded',
  );
  limitScalars(text, MAX_PROJECTION_RECORD_LENGTH, 'limit-exceeded');
  if (projection[1][7].length > MAX_GRANTS) throw new NarrativeFault('limit-exceeded');
}

/**
 * Structural validity only; scalar count versus actualLength, SHA, S/V/G equality and registry
 * consistency are projections.ts checks. Initial shape failures are invalid-capture, late ones
 * evidence-mismatch.
 */
export function parseProjection(v: Plain, phase: 'initial' | 'late'): Projection {
  const projection = shape(
    projectionSchema,
    v,
    phase === 'initial' ? 'invalid-capture' : 'evidence-mismatch',
  );
  checkProjectionBounds(projection, phase);
  return projection;
}

// ---------------------------------------------------------------------------------------------
// P3: eligible descriptors
// ---------------------------------------------------------------------------------------------

const descriptorRefSchema = z.tuple([
  z.string().regex(DESCRIPTOR_ID_PATTERN),
  positiveInteger,
  sha,
  z.string().regex(TOOL_NAME_PATTERN),
  sha,
]);
const descriptorSchema = z.tuple([
  z.string().regex(DESCRIPTOR_ID_PATTERN),
  positiveInteger,
  sha,
  z.string().regex(TOOL_NAME_PATTERN),
  sha,
  // Guidance is 1..1024 UTF-8 bytes: the lower bound is shape, the upper bound a limit.
  scalarText.refine((value) => value.length > 0),
]);

/** Syntax and range only; duplicate ID/tool and guidance-digest agreement are prepare checks. */
export function parseDescriptor(v: Plain): Descriptor {
  const descriptor = shape(descriptorSchema, v, 'capability-mismatch');
  limitBytes(descriptor[5], MAX_DESCRIPTOR_GUIDANCE_BYTES, 'limit-exceeded');
  return descriptor;
}

// ---------------------------------------------------------------------------------------------
// I1: preparation commitment
// ---------------------------------------------------------------------------------------------

/** Exact `{canonical,digest}`; equality with the recomputed bytes and digest is the caller's. */
export function parseCommitment(v: Plain): Commitment {
  const code: RefusalCode = 'delivery-mismatch';
  const record = exactRecord(v, ['canonical', 'digest'], [], code);
  const canonical = shape(scalarText, record['canonical'], code);
  limitBytes(canonical, MAX_COMMITMENT_BYTES, code);
  const digest = shape(sha, record['digest'], code);
  return { canonical, digest };
}

// ---------------------------------------------------------------------------------------------
// I2: terminal candidate
// ---------------------------------------------------------------------------------------------

/** Duplicate comparison key: ECMAScript trim, whitespace collapse, locale-independent lowercase. */
function normalizedChoiceKey(text: string): string {
  return text.trim().replace(/\s+/gu, ' ').toLowerCase();
}

function parseChoice(
  row: Plain,
  code: RefusalCode,
  limitCode: RefusalCode,
): WriterCandidateV1['scene']['choices'][number] {
  const record = exactRecord(row, ['localKey', 'label', 'intent'], ['description'], code);
  // Whole row shape first, then this row's upper bounds.
  const localKey = shape(z.string().regex(LOCAL_KEY_PATTERN), record['localKey'], code);
  const label = shape(nonblankText, record['label'], code);
  const intent = shape(nonblankText, record['intent'], code);
  const description = Object.hasOwn(record, 'description')
    ? shape(scalarText, record['description'], code)
    : undefined;

  limitScalars(label, MAX_LABEL_SCALARS, limitCode);
  limitScalars(intent, MAX_INTENT_SCALARS, limitCode);
  if (description === undefined) return { localKey, label, intent };
  limitScalars(description, MAX_DESCRIPTION_SCALARS, limitCode);
  return { localKey, label, intent, description };
}

function parseScene(value: Plain | undefined, code: RefusalCode, limitCode: RefusalCode) {
  const record = exactRecord(value, ['title', 'paragraphs', 'prompt', 'choices'], [], code);

  const title = shape(nonblankText, record['title'], code);
  limitScalars(title, MAX_TITLE_SCALARS, limitCode);
  limitBytes(title, MAX_TITLE_BYTES, limitCode);

  // Paragraphs: 1..12 nonblank; an empty list is shape, an over-long list a limit (count first).
  const paragraphRows = boundedRows(record['paragraphs'], MAX_PARAGRAPHS, code, limitCode);
  if (paragraphRows.length === 0) throw new NarrativeFault(code);
  const paragraphs: string[] = [];
  let paragraphBytes = 0;
  for (const row of paragraphRows) {
    const paragraph = shape(nonblankText, row, code);
    limitBytes(paragraph, MAX_PARAGRAPH_BYTES, limitCode);
    paragraphBytes += utf8Bytes(paragraph);
    paragraphs.push(paragraph);
  }
  if (paragraphBytes > MAX_PARAGRAPHS_BYTES) throw new NarrativeFault(limitCode);

  const prompt = shape(nonblankText, record['prompt'], code);
  limitScalars(prompt, MAX_PROMPT_SCALARS, limitCode);

  const choiceRows = boundedRows(record['choices'], MAX_CHOICES, code, limitCode);
  if (choiceRows.length === 0) throw new NarrativeFault(code);
  const choices = choiceRows.map((row) => parseChoice(row, code, limitCode));

  return { title, paragraphs, prompt, choices };
}

/**
 * Whole-candidate shape and caps, then duplicate local keys / normalized labels / normalized intents
 * and duplicate evidence/selected aliases (terminal shape failures). Alias syntax is s1..s32 / a1..a32;
 * whether an alias is known or presented is decided against trusted observations in later phases.
 */
export function parseCandidate(v: Plain): WriterCandidateV1 {
  const code: RefusalCode = 'malformed-proposal';
  const limitCode: RefusalCode = 'limit-exceeded';
  const record = exactRecord(v, ['scene', 'evidence', 'selectedCandidates'], [], code);

  const scene = parseScene(record['scene'], code, limitCode);

  const evidence = boundedRows(record['evidence'], MAX_CANDIDATE_EVIDENCE, code, limitCode).map(
    (row) => {
      const entry = exactRecord(row, ['alias', 'relation'], [], code);
      return {
        alias: shape(sourceAliasSchema, entry['alias'], code),
        relation: shape(relationSchema, entry['relation'], code),
      };
    },
  );

  const selectedCandidates = boundedRows(
    record['selectedCandidates'],
    MAX_CANDIDATE_SELECTIONS,
    code,
    limitCode,
  ).map((row) => shape(artifactAliasSchema, row, code));

  const evidenceAliases = new Set(evidence.map((entry) => entry.alias));
  const selectedAliases = new Set(selectedCandidates);
  if (
    evidenceAliases.size !== evidence.length ||
    selectedAliases.size !== selectedCandidates.length
  ) {
    throw new NarrativeFault(code);
  }

  const localKeys = new Set(scene.choices.map((choice) => choice.localKey));
  const labelKeys = new Set(scene.choices.map((choice) => normalizedChoiceKey(choice.label)));
  const intentKeys = new Set(scene.choices.map((choice) => normalizedChoiceKey(choice.intent)));
  const count = scene.choices.length;
  if (localKeys.size !== count || labelKeys.size !== count || intentKeys.size !== count) {
    throw new NarrativeFault(code);
  }

  return { scene, evidence, selectedCandidates };
}

// ---------------------------------------------------------------------------------------------
// I3-I5: observations
// ---------------------------------------------------------------------------------------------

/** Outer observation binding fields in listed order; equality with the input is the caller's. */
export function parseObservationBase(v: Plain): ObservationBase {
  const shapeCode: RefusalCode = 'delivery-mismatch';
  const limitCode: RefusalCode = 'limit-exceeded';
  const record = exactRecord(v, ['scope', 'view', 'grants', 'stageId'], [], shapeCode);

  const scope = shape(scopeSchema, record['scope'], shapeCode);
  const view = shape(viewSchema, record['view'], shapeCode);
  const grants = parseGrantsCountFirst(record['grants'], shapeCode, limitCode);
  const stageId = shape(uuid, record['stageId'], shapeCode);
  return { scope, view, grants, stageId };
}

const lateSourceRowSchema = z.tuple([
  sourceAliasSchema,
  projectionSchema,
  descriptorRefSchema,
]);

/**
 * Rows in supplied order, each shape-checked before its own bounds. Alias continuity, descriptor
 * and relation correspondence, registry and evidence resolution are observations.ts checks.
 */
export function parseLateSources(v: Plain): TerminalObservations['laterSources'] {
  const shapeCode: RefusalCode = 'evidence-mismatch';
  const rows = boundedRows(v, MAX_LATE_SOURCES, shapeCode, 'limit-exceeded');
  return rows.map((row) => {
    const [alias, projection, descriptor] = shape(lateSourceRowSchema, row, shapeCode);
    checkProjectionBounds(projection, 'late');
    return [alias, projection, descriptor] as const;
  });
}

const activeArtifactSchema = z.tuple([
  artifactSchema,
  z.enum(['candidate', 'scratch']),
  z.enum(['story', 'none']),
  z.union([z.null(), scalarText]),
  z.union([z.null(), uuid]),
  documentSchema,
  z.union([z.null(), roleSchema]),
  z.union([z.null(), authoritySchema]),
  z.array(z.union([evidenceSchema, reservedSceneProvenanceSchema])),
]);

/**
 * Structural stage rows only: declared state enum, row arity/ranges and provenance syntax. Open and
 * pending state, nested stage ID, active-version, role and provenance semantics are selection.ts.
 */
export function parseStage(v: Plain): StageSnapshot {
  const shapeCode: RefusalCode = 'selection-mismatch';
  const limitCode: RefusalCode = 'limit-exceeded';
  const record = exactRecord(
    v,
    ['stageId', 'fence', 'state', 'pending', 'activeArtifacts'],
    [],
    shapeCode,
  );

  const stageId = shape(uuid, record['stageId'], shapeCode);
  const fence = shape(nonNegativeInteger, record['fence'], shapeCode);
  const state = shape(z.enum(['open', 'sealed', 'adopted', 'abandoned']), record['state'], shapeCode);
  const pending = shape(z.boolean(), record['pending'], shapeCode);

  const activeArtifacts = boundedRows(record['activeArtifacts'], MAX_ACTIVE_ARTIFACTS, shapeCode, limitCode).map(
    (row) => {
      const artifact = shape(activeArtifactSchema, row, shapeCode);
      if (artifact[8].length > MAX_PROVENANCE_ENTRIES) throw new NarrativeFault(limitCode);
      return artifact;
    },
  );
  return { stageId, fence, state, pending, activeArtifacts };
}

const artifactAliasRowSchema = z.tuple([
  artifactAliasSchema,
  artifactSchema,
  descriptorRefSchema,
]);

/** Alias syntax, exact A tuple and strict DescriptorRef; presentation correspondence is selection.ts. */
export function parseArtifactAliases(v: Plain): TerminalObservations['artifactAliases'] {
  const shapeCode: RefusalCode = 'selection-mismatch';
  const rows = boundedRows(v, MAX_ARTIFACT_ALIASES, shapeCode, 'limit-exceeded');
  return rows.map((row) => shape(artifactAliasRowSchema, row, shapeCode));
}
