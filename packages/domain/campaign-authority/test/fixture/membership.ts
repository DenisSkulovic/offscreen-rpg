/* TEST-ONLY fixture membership (D04-E1-07.T03; FIXTURE 2 H04, CUSTODY 4.2). Pure validators and plan
   derivation over injected, already-read rows. No SQL here; the caller supplies a FixtureReader. Selection is
   by exact IDs and digests only: there is never a latest/title/path fallback. */
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { fail } from '../../dist/server/errors.js';
import type { Base, Scope } from '../../dist/server/tuples.js';
import { MAP_PATH, POINTER_TAG, SEED, buildPlan, decodeCatalogue, decodeExact, encodeExact, parseRevision, parseRootMembers, parseRootTuple, pointerPayload } from './codec.js';
import type { Encoded, Exact, F, G, GEntry, Level, Matrix, Member, Plan, R, Source } from './codec.js';
import type { RevisionTuple, RootMember } from './codec.js';

const KIB = 1024;
export const FACT_PATH = 'world/fixture-latch.md';
export const FACT_TEXT = 'The latch is marked with blue glass.';
export const OFFERS = {
  'inspect-latch': ['inspect-latch', 'Inspect the latch', 'Inspect the greenhouse latch', null],
  'ask-caretaker': ['ask-caretaker', 'Ask the caretaker', 'Ask the caretaker about the greenhouse', null],
  continue: ['continue', 'Continue', 'Continue from the observed situation', null],
} as const;

/** Injected exact-key reader (the caller performs scoped SQL reads; absent row => null). */
export interface FixtureReader {
  /** fx_root by exact (library_id, root_id): canonical members + members digest, plus ordinal and parent ref (root digest inputs). */
  readRoot(libraryId: UUID, rootId: UUID): (Exact & { ordinal: number; parent: F | null }) | null;
  /** fx_revision by exact (library_id, document_id, revision_id, generation): canonical tuple + digest. */
  readRevision(libraryId: UUID, documentId: UUID, revisionId: Sha256, generation: number): Exact | null;
}
export type MountRow = {
  ownerId: string; grantId: UUID; attachmentId: UUID; releaseId: UUID; catalogueF: F; mountedR: R;
  releaseEpoch: number; grantEpoch: number; enabled: boolean;
};
export type PermissionRow = { ownerId: string; enabled: boolean; readAllowed: boolean; writeAllowed: boolean; epoch: number };
export type SelectionContext = {
  ownerId: string;
  /** Captured base V[0]. */
  baseRoot: R;
  /** Captured grant vector G. */
  g: G;
  /** Owner-scoped catalogue seed record (canonical + digest), required for a mounted source. */
  catalogue: Exact | null;
  /** Current mount row (rights recheck); null in historical mode or when absent. */
  currentMount: MountRow | null;
  /** Captured mount row at admission. */
  capturedMount: MountRow | null;
  currentPermission: PermissionRow | null;
  /** 'current' rechecks live rights; 'historical' verifies retained bytes and captured relationship only. */
  mode: 'current' | 'historical';
};

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const must = (c: boolean, code: 'refused-shape' | 'corrupt-retained' = 'refused-shape'): void => {
  if (!c) fail(code);
};

function decodeRoot(reader: FixtureReader, r: R): Encoded<readonly RootMember[]> {
  const row = reader.readRoot(r[0], r[1]);
  if (row === null) return fail('corrupt-retained');
  const e = decodeExact(row, parseRootMembers, 32 * KIB);
  // R carries SHA256 of the CUSTODY root tuple, so recompute it from the retained members, ordinal and parent.
  const t = encodeExact(['narrative.fixture-root.v1', r[0], row.ordinal, r[1], row.parent, e.value], parseRootTuple, 40 * KIB);
  must(t.sha256 === r[2], 'corrupt-retained');
  return e;
}

/** (1) Exact Member: root canonical+digest, matching tuple, revision bytes+digest, optional expected payload. */
export function validateMember(
  reader: FixtureReader, member: Member,
  expect: { root: R; path?: string; role?: string; payload?: string },
): RevisionTuple {
  const [r, path, role, slotId, versionId, d] = member;
  must(same(r, expect.root));
  if (expect.path !== undefined) must(path === expect.path);
  if (expect.role !== undefined) must(role === expect.role);
  const root = decodeRoot(reader, r);
  const hits = root.value.filter((m) => m[0] === path && m[1] === role && m[2] === slotId && m[3] === versionId && same(m[4], d));
  must(hits.length === 1);
  const row = reader.readRevision(r[0], d[1], d[2], d[3]);
  if (row === null) return fail('corrupt-retained');
  const rev = decodeExact(row, parseRevision, 192 * KIB);
  must(rev.sha256 === d[2], 'corrupt-retained');
  const t = rev.value;
  must(t[1] === d[0] && t[2] === r[0] && t[3] === d[1] && t[4] === d[3] && t[5] === slotId && t[6] === versionId && t[7] === role && t[8] === path, 'corrupt-retained');
  if (expect.payload !== undefined) must(t[9] === expect.payload, 'corrupt-retained');
  return t;
}

/** (2) Exact Source: local or mounted per FIXTURE 2; mounted rights/owner/epochs compared to injected rows. */
export function validateSource(reader: FixtureReader, source: Source, ctx: SelectionContext): void {
  if (source[0] === 'local') {
    must(ctx.g.length === 0);
    validateMember(reader, source[1], { root: ctx.baseRoot, path: MAP_PATH, role: 'map', payload: SEED.mapText });
    return;
  }
  const [, pointer, catalogueF, sourceMember, grant] = source;
  must(ctx.g.length === 1 && same(ctx.g[0], grant));
  must(ctx.catalogue !== null);
  const cat = decodeCatalogue(ctx.catalogue as Exact);
  must(cat.value[1] === ctx.ownerId);
  must(cat.value[2] === catalogueF[0] && cat.sha256 === catalogueF[1]);
  must(same(cat.value[12], sourceMember));
  must(cat.value[13][0] === grant[0] && cat.value[13][1] === grant[1] && cat.value[13][2] === grant[3]);
  validateMember(reader, pointer, { root: ctx.baseRoot, path: MAP_PATH, role: 'map', payload: pointerPayload(catalogueF, sourceMember, grant) });
  validateMember(reader, sourceMember, { root: sourceMember[0], path: MAP_PATH, role: 'map', payload: SEED.mapText });
  const bound = (m: MountRow | null): void => {
    must(m !== null);
    const x = m as MountRow;
    must(x.ownerId === ctx.ownerId && x.grantId === grant[3] && x.attachmentId === grant[0] && x.releaseId === grant[1]);
    must(same(x.catalogueF, catalogueF) && same(x.mountedR, sourceMember[0]));
    must(x.releaseEpoch === grant[2] && x.grantEpoch === grant[4] && x.releaseEpoch > 0 && x.grantEpoch > 0);
  };
  bound(ctx.capturedMount);
  if (ctx.mode === 'current') {
    bound(ctx.currentMount);
    must((ctx.currentMount as MountRow).enabled);
    const p = ctx.currentPermission;
    must(p !== null && p.ownerId === ctx.ownerId && p.enabled && p.readAllowed && p.epoch > 0);
  }
}

const RANK: Record<Level, number> = { 'reference-only': 0, 'compatible-additions': 1, broad: 2 };
const worldElements = (m: Matrix): Level => {
  const e = m.find((x) => x[0] === 'world-elements');
  must(e !== undefined);
  return (e as readonly [string, Level])[1];
};

/** Continuity: exact scene-2 fact via original plan + fact row, verified at the captured root; else null. */
export function resolveContinuity(
  reader: FixtureReader, baseRoot: R,
  scene2: { plan: Exact; factMember: Member | null } | null,
): Member | null {
  const root = decodeRoot(reader, baseRoot);
  const present = root.value.some((m) => m[0] === FACT_PATH);
  if (scene2 === null) {
    must(!present);
    return null;
  }
  const plan = decodeExact(scene2.plan, (v) => (Array.isArray(v) && v[0] === 'narrative.fixture-plan.v1' ? (v as unknown as Plan) : null), 8 * KIB).value;
  must(plan[4] === 'inspect-latch');
  if (plan[7] === null) {
    must(scene2.factMember === null && !present);
    return null;
  }
  must(scene2.factMember !== null);
  const fm = scene2.factMember as Member;
  const [docId, slotId, versionId, path] = plan[7];
  must(fm[1] === path && fm[2] === 'fact' && fm[3] === slotId && fm[4] === versionId && fm[5][1] === docId);
  const t = validateMember(reader, fm, { root: baseRoot, path: FACT_PATH, role: 'fact' });
  const payload = JSON.parse(t[9]) as [string, unknown, [string, string]];
  must(Array.isArray(payload) && payload.length === 3 && payload[0] === FACT_TEXT, 'corrupt-retained');
  must(same(payload[1], plan[6]) && payload[2][1] === scene2.plan.sha256, 'corrupt-retained');
  return fm;
}

export type PlanInput = {
  scope: Scope; captureSha: Sha256; stageId: UUID; base: Base; baseRoot: R;
  /** Already validated via validateSource; required for inspect-latch. */
  source: Source | null;
  effective: Matrix;
  /** IDs generated once by the stage owner and replayed verbatim. */
  factIds: { documentId: UUID; slotId: UUID; versionId: UUID } | null;
  /** All existing/reserved scene and genesis IDs; the fact IDs must be distinct from them. */
  usedIds: ReadonlySet<string>;
  continuity: Member | null;
};

/** (3) Deterministic Plan by base sequence and stored choice (never a scenario label or plan flag). */
export function derivePlan(reader: FixtureReader, i: PlanInput): Encoded<Plan> {
  const mk = (kind: Plan[4], src: Source | null, fact: Plan[7], cont: Member | null): Encoded<Plan> =>
    buildPlan(['narrative.fixture-plan.v1', i.scope, i.captureSha, i.stageId, kind, i.base, src, fact, cont]);
  if (i.base[0] === 'opening') return mk('opening', null, null, null);
  const [, sequence, , , , , choice] = i.base;
  must(Number.isInteger(sequence) && sequence >= 1);
  const offer = OFFERS[choice[1] as keyof typeof OFFERS];
  must(offer !== undefined && choice[1] === offer[0] && choice[2] === offer[1] && choice[3] === offer[2] && choice[4] === null);
  if (sequence === 1) {
    if (choice[1] === 'ask-caretaker') return mk('ask-caretaker', null, null, null);
    must(choice[1] === 'inspect-latch' && i.source !== null);
    let fact: Plan[7] = null;
    if (RANK[worldElements(i.effective)] >= RANK['compatible-additions']) {
      must(i.factIds !== null);
      const f = i.factIds as NonNullable<PlanInput['factIds']>;
      const ids = [f.documentId, f.slotId, f.versionId];
      must(new Set(ids).size === 3 && ids.every((x) => !i.usedIds.has(x)));
      must(!decodeRoot(reader, i.baseRoot).value.some((m) => m[0] === FACT_PATH));
      fact = [f.documentId, f.slotId, f.versionId, FACT_PATH];
    }
    return mk('inspect-latch', i.source, fact, null);
  }
  must(choice[1] === 'continue');
  if (i.continuity !== null) must(same(i.continuity[0], i.baseRoot) && i.continuity[1] === FACT_PATH && i.continuity[2] === 'fact');
  return mk('continue', null, null, i.continuity);
}

export type { GEntry };
export { POINTER_TAG };
