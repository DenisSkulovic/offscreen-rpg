// Exact active artifact selection and provenance (I6 selection part; CONSTRUCTION §5, NARRATIVE-V1 §4).
//
// Pure synchronous validation of the already-parsed, detached I5 stage and alias rows. It checks the
// supplied trusted projection only: no live Library authority, no target authorization, no collision
// check against Library state, no module state, IO or mutation. Selection semantics refuse with
// selection-mismatch; upper bounds with limit-exceeded. Output is freshly allocated.

import { compareAscii, utf8Bytes } from './commitments.js';
import { NarrativeFault } from './contracts.js';
import type {
  A,
  ActiveArtifact,
  Authority,
  E,
  Provenance,
  Role,
  TerminalObservations,
  UUID,
  WriterCandidateV1,
} from './contracts.js';
import type { PreparedContext } from './prepare.js';

const MAX_ACTIVE_ARTIFACTS = 16;
const MAX_ARTIFACT_ALIASES = 32;
const MAX_PROVENANCE_ENTRIES = 32;
const MAX_PATH_BYTES = 320;
const MAX_PATH_SEGMENTS = 16;

const MUTATION_IDS: ReadonlySet<string> = new Set([
  'workbench.create-scratch',
  'workbench.revise-scratch',
  'workbench.create-candidate',
  'workbench.revise-member',
  'workbench.revise-candidate',
  'workbench.discard',
]);
const CANDIDATE_MUTATION_IDS: ReadonlySet<string> = new Set([
  'workbench.create-candidate',
  'workbench.revise-member',
  'workbench.revise-candidate',
]);
/** Descriptors through which a candidate alias may have been presented. */
const ALIAS_DESCRIPTOR_IDS: ReadonlySet<string> = new Set([
  'workbench.inspect',
  'workbench.read',
  'workbench.create-candidate',
  'workbench.revise-member',
  'workbench.revise-candidate',
]);
const RESERVED_ROOT_FILES: ReadonlySet<string> = new Set([
  'STORY_PROMPT.md',
  'STORYTELLER_PROFILE.md',
  'START.md',
]);
const RESERVED_PREFIXES: ReadonlySet<string> = new Set(['scenes', 'system', 'world', 'rules']);
const ALIAS_PATTERN = /^a([1-9][0-9]*)$/;
// eslint-disable-next-line no-control-regex
const CONTROL_PATTERN = /[\u0000-\u001f\u0080-\u009f]/;
const LONE_SURROGATE_PATTERN = /[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/;

function mismatch(): never {
  throw new NarrativeFault('selection-mismatch');
}

/** Detached plain tuples only, so compact JSON equality is exact structural equality. */
function same(left: unknown, right: unknown): boolean {
  return JSON.stringify(left) === JSON.stringify(right);
}

/** D02 SCHEMA §3 lexical rules plus the ordinary-writer Markdown/reserved-path restrictions. */
function isOrdinaryStoryPath(path: string): boolean {
  if (path.length === 0 || LONE_SURROGATE_PATTERN.test(path)) return false;
  if (path.normalize('NFC') !== path) return false;
  if (utf8Bytes(path) > MAX_PATH_BYTES) return false;
  if (path.includes('\\') || CONTROL_PATTERN.test(path)) return false; // includes NUL
  if (!path.endsWith('.md')) return false;
  const segments = path.split('/');
  if (segments.length > MAX_PATH_SEGMENTS) return false;
  for (const segment of segments) {
    if (segment === '' || segment === '.' || segment === '..') return false;
  }
  if (segments.length === 1 && RESERVED_ROOT_FILES.has(path)) return false;
  const first = segments[0];
  if (first === undefined || RESERVED_PREFIXES.has(first)) return false;
  return true;
}

/** Ordinary D02 role/authority subset for a Story candidate (CONTRACT §2 selected subset table). */
function ordinaryCombo(role: Role | null, authority: Authority | null): boolean {
  switch (role) {
    case 'lore':
      return authority === 'canon' || authority === 'attributed';
    case 'identity':
    case 'relationship':
    case 'narrative-thread':
      return authority === 'canon';
    case 'private-possibility':
      return authority === 'noncanonical';
    default:
      return false;
  }
}

function isSceneTag(entry: Provenance): entry is readonly ['reserved-scene.v1', UUID] {
  return entry[0] === 'reserved-scene.v1';
}

/**
 * Validates one active row (everything except per-selection view/evidence checks).
 * `stageId` is the already bound stage; `reservedSceneId` the prepared scene.
 */
function validateRow(row: ActiveArtifact, stageId: UUID, reservedSceneId: UUID): void {
  const [artifact, kind, targetClass, path, base, , role, authority, provenance] = row;
  if (artifact[0] !== stageId) mismatch();
  if (provenance.length > MAX_PROVENANCE_ENTRIES) throw new NarrativeFault('limit-exceeded');

  const seen = new Set<string>();
  for (const entry of provenance) {
    const key = JSON.stringify(entry);
    if (seen.has(key)) mismatch(); // duplicate provenance tuple
    seen.add(key);
    if (isSceneTag(entry) && entry[1] !== reservedSceneId) mismatch();
  }

  if (kind === 'scratch') {
    if (
      targetClass !== 'none' ||
      path !== null ||
      base !== null ||
      role !== null ||
      authority !== null ||
      provenance.length !== 0
    ) {
      mismatch();
    }
    return;
  }
  // Candidate: story target, ordinary path, ordinary role/authority, nonempty provenance.
  if (targetClass !== 'story' || path === null || !isOrdinaryStoryPath(path)) mismatch();
  if (!ordinaryCombo(role, authority)) mismatch();
  if (provenance.length < 1) mismatch();
}

/**
 * Validates the stage, all active rows and the alias history, then returns the exact selected
 * `A` tuples sorted by artifact UUID in ASCII order. Evidence order is the caller's.
 */
export function resolveSelection(
  context: PreparedContext,
  observations: TerminalObservations,
  candidate: WriterCandidateV1,
  evidence: readonly E[],
): readonly A[] {
  const stage = observations.stage;
  const input = context.input;

  // Stage semantics, even for an empty selection.
  if (
    stage.stageId !== input.stageId ||
    observations.stageId !== input.stageId ||
    stage.stageId !== observations.stageId
  ) {
    mismatch();
  }
  if (stage.state !== 'open' || stage.pending !== false) mismatch();
  if (!Number.isSafeInteger(stage.fence) || stage.fence < 0 || Object.is(stage.fence, -0)) mismatch();
  if (stage.activeArtifacts.length > MAX_ACTIVE_ARTIFACTS) throw new NarrativeFault('limit-exceeded');
  if (observations.artifactAliases.length > MAX_ARTIFACT_ALIASES) {
    throw new NarrativeFault('limit-exceeded');
  }

  // Selected capabilities, from the prepared (not observed) descriptor selection.
  const selectedIds = new Set(context.prepared.selectedDescriptorRefs.map((ref) => ref[0]));
  const hasMutation = [...selectedIds].some((id) => MUTATION_IDS.has(id));
  const hasCandidateMutation = [...selectedIds].some((id) => CANDIDATE_MUTATION_IDS.has(id));

  // Fence: zero admits no rows; positive requires a selected mutation capability.
  if (stage.fence === 0) {
    if (stage.activeArtifacts.length !== 0 || observations.artifactAliases.length !== 0) mismatch();
  } else if (!hasMutation) {
    mismatch();
  }

  // All active rows, before any selection.
  const artifactIds = new Set<string>();
  const versionIds = new Set<string>();
  const targetPaths = new Set<string>();
  for (const row of stage.activeArtifacts) {
    validateRow(row, stage.stageId, input.reservedSceneId);
    const [artifact, kind, , path] = row;
    if (artifactIds.has(artifact[1]) || versionIds.has(artifact[2])) mismatch();
    artifactIds.add(artifact[1]);
    versionIds.add(artifact[2]);
    if (kind === 'candidate' && path !== null) {
      if (targetPaths.has(path)) mismatch(); // duplicate target (byte-exact, case-sensitive)
      targetPaths.add(path);
    }
  }

  // Alias history: consecutive a1.., exact stage, unique exact A, selected eligible descriptor.
  const aliasToArtifact = new Map<string, A>();
  const seenA = new Set<string>();
  observations.artifactAliases.forEach(([alias, artifact, descriptor], index) => {
    const match = ALIAS_PATTERN.exec(alias);
    if (match === null || Number(match[1]) !== index + 1) mismatch();
    if (artifact[0] !== stage.stageId) mismatch(); // foreign stage
    const key = JSON.stringify(artifact);
    if (seenA.has(key)) mismatch(); // an A is never re-aliased
    seenA.add(key);
    if (
      !ALIAS_DESCRIPTOR_IDS.has(descriptor[0]) ||
      !context.prepared.selectedDescriptorRefs.some((selected) => same(selected, descriptor))
    ) {
      mismatch();
    }
    aliasToArtifact.set(alias, artifact);
  });

  // Selection.
  if (candidate.selectedCandidates.length > 0 && !hasCandidateMutation) mismatch();
  const selected: A[] = [];
  for (const alias of candidate.selectedCandidates) {
    const artifact = aliasToArtifact.get(alias);
    if (artifact === undefined) mismatch(); // missing alias
    const row = stage.activeArtifacts.find((active) => same(active[0], artifact));
    if (row === undefined) mismatch(); // stale or discarded version, even if the artifact is active
    if (row[1] !== 'candidate') mismatch(); // scratch is never selectable
    const provenance = row[8];
    for (const entry of provenance) {
      if (isSceneTag(entry)) continue; // exact scene already checked; never evidence
      if (!same(entry[0][0], input.view)) mismatch(); // captured view
      if (!evidence.some((resolved) => same(resolved, entry))) mismatch();
    }
    selected.push(structuredClone(artifact) as unknown as A);
  }

  return selected.sort((left, right) => compareAscii(left[1], right[1]));
}
