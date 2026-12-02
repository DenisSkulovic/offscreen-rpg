/* TEST-ONLY fixture stage ports (D04-E1-08.T03): planStage, reserveStage and insertStage.
   planStage derives the immutable Stage/Plan from the EXACT retained capture base (stored choice, offer, source) and
   the immutable effective policy, never a scenario flag or label, by reusing membership.validateSource and
   membership.derivePlan. It takes NO locks (original custody/selected-root locks are already held by the caller) and
   runs strictly BEFORE the budget charge, so a wrong choice, crossed source or forbidden fact refuses before any row.
   reserveStage is in memory only: it verifies the plan and reserves the exact IDs. insertStage persists the single
   fx_custody row only AFTER the operation FK exists, with the identical prevalidated plan re-derived from the same
   locked rows, and takes no new authority lock. IDs are generated once; a replay re-derives identical bytes from the
   retained row and never allocates. The plan is private: nothing here is exported through a public shape.
   SQL (loadSnapshot, planStage reads, insertStage) is source-reviewed only; selectStagePlan/buildStage are pure. */
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Transaction } from '@offscreen/db';
import { CampaignAuthorityFailure, fail } from '../../dist/server/errors.js';
import { lookupOperationById, lookupSceneInCampaign } from '../../dist/server/rows.js';
import { activeContextBinding } from '../../dist/server/transactions.js';
import { parseStage } from '../../dist/server/tuples.js';
import type { Capture, Stage } from '../../dist/server/tuples.js';
import type { Binding, PortResult, StagePlan, StageReservation, TxContext } from '../../dist/server/ports.js';
import {
  MAP_PATH, buildLocalSource, buildMountedSource, decodeExact, encodeExact, memberOf, parseF, parsePlan, parseRootMembers,
} from './codec.js';
import type { Encoded, Exact, F, G, Member, Plan, R, Source } from './codec.js';
import type { Level, Matrix } from './codec.js';
import { FACT_PATH, derivePlan, resolveContinuity, validateSource } from './membership.js';
import type { FixtureReader, MountRow, PlanInput, SelectionContext } from './membership.js';
import { fxCatalogue, fxCustody, fxMount, fxPermission, fxRevision, fxRoot } from './schema.js';
import type { FixtureTx } from './seed.js';

const KIB = 1024;
const db = (tx: Transaction): FixtureTx => tx as unknown as FixtureTx;
const LEVELS: readonly string[] = ['reference-only', 'compatible-additions', 'broad'];
const DOMAIN_COUNT = 5;

export type StageIds = {
  readonly stageId: UUID;
  readonly planId: UUID;
  readonly fact: { readonly documentId: UUID; readonly slotId: UUID; readonly versionId: UUID } | null;
};
export type StageRefusalReason = 'refused-shape' | 'policy' | 'choice' | 'source';
export type Scene2Rows = { plan: Exact; factMember: Member | null } | null;

export type SelectInput = {
  readonly reader: FixtureReader;
  readonly ctx: SelectionContext;
  readonly capture: Encoded<Capture>;
  readonly effective: Matrix;
  /** The stage-owner IDs, generated once (fresh) or taken from the retained row (replay). */
  readonly ids: StageIds;
  readonly usedIds: ReadonlySet<string>;
  /** Exact source chosen from the captured root and catalogue (inspect-latch only); never from a flag. */
  readonly source: Source | null;
  readonly scene2: Scene2Rows;
  /** Choice tuples of the stored offer for the base scene, when the caller could read it; null for opening. */
  readonly storedChoices: readonly unknown[] | null;
};

export type Selection = { readonly stage: Encoded<Stage>; readonly plan: Encoded<Plan> };
export type SelectionOutcome = { readonly status: 'ok'; readonly value: Selection } | { readonly status: 'refused'; readonly reason: StageRefusalReason };

const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

export function parseEffective(raw: unknown): Matrix {
  if (!Array.isArray(raw) || raw.length !== DOMAIN_COUNT) return fail('corrupt-retained');
  for (const e of raw) if (!Array.isArray(e) || e.length !== 2 || typeof e[0] !== 'string' || !LEVELS.includes(e[1] as string)) return fail('corrupt-retained');
  return raw as unknown as Matrix;
}
const worldLevel = (m: Matrix): Level => (m.find((x) => x[0] === 'world-elements')?.[1] ?? fail('corrupt-retained'));
const factPermitted = (m: Matrix): boolean => worldLevel(m) !== 'reference-only';

/** Whether the stored offer actually contains the exact captured choice (tuple form or id+label+intent object form). */
export function offerContainsChoice(offer: unknown, choice: readonly unknown[]): boolean {
  if (same(offer, choice)) return true;
  if (Array.isArray(offer)) return offer.some((x) => offerContainsChoice(x, choice));
  if (offer !== null && typeof offer === 'object') {
    const vals = Object.values(offer as Record<string, unknown>);
    if (vals.includes(choice[0]) && vals.includes(choice[2]) && vals.includes(choice[3])) return true;
    return vals.some((x) => offerContainsChoice(x, choice));
  }
  return false;
}

/**
 * Pure. Derive the immutable Stage and Plan. Failures that are caller/selection faults return a typed refusal (no
 * row is created by the caller); corrupt retained rows still throw `corrupt-retained`.
 */
export function selectStagePlan(i: SelectInput): SelectionOutcome {
  try {
    const cap = i.capture.value;
    const base = cap[8];
    // Forbidden fact: IDs may exist only when this exact plan can reserve a fact (inspect-latch at sequence 1, permitted).
    const wantsFact = base[0] === 'decision' && base[1] === 1 && base[6][1] === 'inspect-latch' && factPermitted(i.effective);
    if (i.ids.fact !== null && !wantsFact) return { status: 'refused', reason: 'policy' };
    if (base[0] === 'decision') {
      if (i.storedChoices === null || !offerContainsChoice(i.storedChoices, base[6])) return { status: 'refused', reason: 'choice' };
      if (base[1] === 1 && base[6][1] === 'inspect-latch') {
        if (i.source === null) return { status: 'refused', reason: 'source' };
        validateSource(i.reader, i.source, i.ctx);
      } else if (i.source !== null) return { status: 'refused', reason: 'source' };
    } else if (i.source !== null) return { status: 'refused', reason: 'source' };
    const continuity = base[0] === 'decision' && base[1] >= 2 ? resolveContinuity(i.reader, cap[6][0], i.scene2) : null;
    const input: PlanInput = {
      scope: cap[1], captureSha: i.capture.sha256, stageId: i.ids.stageId, base, baseRoot: cap[6][0], source: i.source,
      effective: i.effective, factIds: wantsFact ? i.ids.fact : null, usedIds: i.usedIds, continuity,
    };
    if (wantsFact && i.ids.fact === null) return { status: 'refused', reason: 'refused-shape' };
    const plan = derivePlan(i.reader, input);
    return { status: 'ok', value: { stage: buildStage(i.capture, i.ids.stageId, [i.ids.planId, plan.sha256]), plan } };
  } catch (e) {
    if (e instanceof CampaignAuthorityFailure && e.code === 'refused-shape') return { status: 'refused', reason: 'refused-shape' };
    throw e;
  }
}

/** Stage tuple per CUSTODY 4.2: [tag,S,reservedSceneId,captureSha,V,G,stageId,planF]. */
export function buildStage(capture: Encoded<Capture>, stageId: UUID, planF: F): Encoded<Stage> {
  const c = capture.value;
  return encodeExact(['narrative.fixture-stage.v1', c[1], c[2], capture.sha256, c[6], c[7], stageId, planF], parseStage, 8 * KIB);
}

/** Pure. In-memory reservation check: the plan/stage pair is exactly consistent with the capture. */
export function reserveFromPlan(capture: Encoded<Capture>, p: StagePlan): StageReservation {
  const c = capture.value;
  const st = p.stage.value;
  const pl = p.plan.value;
  const planF = st[7];
  const ok =
    same(st[1], c[1]) && st[2] === c[2] && st[3] === capture.sha256 && same(st[4], c[6]) && same(st[5], c[7]) &&
    planF[1] === p.plan.sha256 && same(pl[1], c[1]) && pl[2] === capture.sha256 && pl[3] === st[6] && same(pl[5], c[8]);
  if (!ok) return fail('refused-shape');
  const re = decodeExact(p.plan, parsePlan, 8 * KIB);
  const rs = decodeExact(p.stage, parseStage, 8 * KIB);
  if (re.sha256 !== p.plan.sha256 || rs.sha256 !== p.stage.sha256) return fail('corrupt-retained');
  return { stage: p.stage, plan: p.plan, planF: parseFOf(planF) };
}
const parseFOf = (f: F): F => {
  const e = encodeExact(f, parseF, 256);
  return JSON.parse(e.canonical) as F;
};

/* ------------------------------------------------------------------------------------------ snapshot reads */

type RootRow = Exact & { ordinal: number; parent: F | null };
type Snapshot = {
  reader: FixtureReader;
  used: Set<string>;
  catalogue: Exact | null;
  captured: MountRow | null;
  current: MountRow | null;
  permission: SelectionContext['currentPermission'];
  rootMembers: ReadonlyMap<string, Encoded<readonly import('./codec.js').RootMember[]>>;
};

async function loadLibrary(tx: Transaction, libraryId: UUID, roots: Map<string, RootRow>, revs: Map<string, Exact>, used: Set<string>): Promise<void> {
  const rr = await db(tx).select().from(fxRoot).where(eq(fxRoot.libraryId, libraryId));
  for (const r of rr) {
    const parent = r.parentRootId === null ? null : ([r.parentRootId, rr.find((x) => x.rootId === r.parentRootId)?.rootDigest ?? ''] as unknown as F);
    roots.set(`${libraryId}|${r.rootId}`, { canonical: r.membersCanonical, sha256: r.membersSha, ordinal: r.ordinal, parent } as RootRow);
  }
  const vr = await db(tx).select().from(fxRevision).where(eq(fxRevision.libraryId, libraryId));
  for (const v of vr) {
    revs.set(`${libraryId}|${v.documentId}|${v.revisionId}|${v.generation}`, { canonical: v.tupleCanonical, sha256: v.tupleSha } as Exact);
    used.add(v.documentId); used.add(v.slotId); used.add(v.versionId);
  }
}

const mountOf = (m: typeof fxMount.$inferSelect | undefined, libraryId: UUID | null): MountRow | null =>
  m === undefined || libraryId === null ? null : ({
    ownerId: m.ownerId, grantId: m.grantId, attachmentId: m.attachmentId, releaseId: m.releaseId,
    catalogueF: [m.catalogueId, m.catalogueSha], mountedR: [libraryId, m.mountedRootId, m.mountedRootSha, 'library.root.v1'],
    releaseEpoch: m.releaseEpoch, grantEpoch: m.grantEpoch, enabled: m.enabled,
  } as unknown as MountRow);

/** Plain reads under the already-held locks; no FOR UPDATE, no lock taken here. */
async function loadSnapshot(tx: Transaction, b: Binding, cap: Capture): Promise<Snapshot> {
  const ownerId = b.operation.ownerId;
  const roots = new Map<string, RootRow>();
  const revs = new Map<string, Exact>();
  const used = new Set<string>([cap[2], b.operation.operationId, cap[1][1], cap[1][3]]);
  await loadLibrary(tx, cap[6][0][0], roots, revs, used);
  let catalogue: Exact | null = null;
  let captured: MountRow | null = null;
  let current: MountRow | null = null;
  const g = cap[7];
  if (g.length === 1) {
    const grant = g[0] as G[number];
    const cat = await db(tx).select().from(fxCatalogue).where(eq(fxCatalogue.ownerId, ownerId));
    const c = cat.find((x) => x.catalogueId === b.setup.value[11][0]);
    if (c !== undefined) catalogue = { canonical: c.seedCanonical, sha256: c.seedSha } as Exact;
    const m = await db(tx).select().from(fxMount).where(and(eq(fxMount.ownerId, ownerId), eq(fxMount.grantId, grant[3])));
    const r = catalogue === null ? undefined : ((JSON.parse(catalogue.canonical) as unknown[])[12] as Member | undefined);
    if (r !== undefined) await loadLibrary(tx, r[0][0], roots, revs, used);
    current = mountOf(m[0], r === undefined ? null : r[0][0]);
    captured = current; // the captured relationship is the original grant; epochs are compared by validateSource
  }
  const perm = (await db(tx).select().from(fxPermission).where(eq(fxPermission.ownerId, ownerId)))[0];
  const reader: FixtureReader = {
    readRoot: (lib, id) => roots.get(`${lib}|${id}`) ?? null,
    readRevision: (lib, doc, rev, gen) => revs.get(`${lib}|${doc}|${rev}|${gen}`) ?? null,
  };
  return {
    reader, used, catalogue, captured, current, rootMembers: new Map(),
    permission: perm === undefined ? null : { ownerId: perm.ownerId, enabled: perm.enabled, readAllowed: perm.readAllowed, writeAllowed: perm.writeAllowed, epoch: perm.epoch },
  };
}

/** Exact source from the captured root (and exact mounted catalogue); no latest/title fallback. Null when none. */
function sourceFromRoot(reader: FixtureReader, cap: Capture, catalogue: Exact | null): Source | null {
  const baseR: R = cap[6][0];
  const row = reader.readRoot(baseR[0], baseR[1]);
  if (row === null) return null;
  const members = decodeExact(row, parseRootMembers, 32 * KIB).value;
  const m = members.filter((x) => x[0] === MAP_PATH && x[1] === 'map');
  if (m.length !== 1) return null;
  const mapMember = memberOf(baseR, m[0] as (typeof members)[number]).value;
  if (cap[7].length === 0) return buildLocalSource(mapMember).value;
  if (catalogue === null) return null;
  const rec = JSON.parse(catalogue.canonical) as unknown[];
  const catalogueF = [rec[2], catalogue.sha256] as unknown as F;
  return buildMountedSource(mapMember, catalogueF, rec[12] as Member, cap[7][0] as G[number]).value;
}

async function loadScene2(tx: Transaction, ownerId: string, reader: FixtureReader, baseRoot: R): Promise<Scene2Rows> {
  const rows = await db(tx).select().from(fxCustody).where(eq(fxCustody.ownerId, ownerId));
  const plans = rows.filter((r) => (JSON.parse(r.planCanonical) as unknown[])[4] === 'inspect-latch');
  if (plans.length !== 1) return null; // none, or ambiguous: resolveContinuity then requires the fact to be absent
  const p = plans[0] as (typeof rows)[number];
  const root = reader.readRoot(baseRoot[0], baseRoot[1]);
  let factMember: Member | null = null;
  if (root !== null) {
    const hit = decodeExact(root, parseRootMembers, 32 * KIB).value.filter((x) => x[0] === FACT_PATH && x[1] === 'fact');
    if (hit.length === 1) factMember = memberOf(baseRoot, hit[0] as (typeof hit)[number]).value;
  }
  return { plan: { canonical: p.planCanonical, sha256: p.planSha } as Exact, factMember };
}

/* ------------------------------------------------------------------------------------------ ports */

const reservations = new WeakMap<object, WeakSet<object>>();

function bindingOf(tx: Transaction, ctx: TxContext): { binding: Binding; capture: Encoded<Capture> } {
  const a = activeContextBinding(tx, ctx);
  const cap = a?.binding.capture ?? null;
  if (a === null || cap === null || !same(a.scope, cap.value[1]) || a.binding.operation.captureSha !== cap.sha256) return fail('refused-shape');
  return { binding: a.binding, capture: cap };
}

type Derivation = { selection: SelectionOutcome; existing: (typeof fxCustody.$inferSelect) | null };

async function derive(tx: Transaction, binding: Binding, capture: Encoded<Capture>, forced: StageIds | null): Promise<Derivation> {
  const cap = capture.value;
  const ownerId = binding.operation.ownerId;
  const rows = await db(tx).select().from(fxCustody).where(eq(fxCustody.operationId, binding.operation.operationId));
  if (rows.length > 1) return fail('corrupt-retained');
  const existing = rows[0] ?? null;
  const effective = parseEffective(binding.setup.value[20]);
  const snap = await loadSnapshot(tx, binding, cap);
  const base = cap[8];
  // IDs: retained row (replay) > forced reservation > freshly generated exactly once here.
  let ids: StageIds;
  if (existing !== null) {
    const stored = decodeExact({ canonical: existing.planCanonical, sha256: existing.planSha } as Exact, parsePlan, 8 * KIB).value;
    ids = { stageId: existing.stageId as UUID, planId: existing.planId as UUID, fact: stored[7] === null ? null : { documentId: stored[7][0], slotId: stored[7][1], versionId: stored[7][2] } };
  } else if (forced !== null) ids = forced;
  else {
    const wants = base[0] === 'decision' && base[1] === 1 && base[6][1] === 'inspect-latch' && factPermitted(effective);
    ids = { stageId: randomUUID() as UUID, planId: randomUUID() as UUID, fact: wants ? { documentId: randomUUID() as UUID, slotId: randomUUID() as UUID, versionId: randomUUID() as UUID } : null };
  }
  const scene = base[0] === 'decision' ? await lookupSceneInCampaign(tx, cap[1][1], base[2]) : null;
  const storedChoices = scene !== null && scene.status === 'ok' && scene.row.offerId === base[3] ? [JSON.parse(scene.row.offer.canonical) as unknown] : null;
  const ctx: SelectionContext = {
    ownerId, baseRoot: cap[6][0], g: cap[7], catalogue: snap.catalogue, currentMount: snap.current, capturedMount: snap.captured,
    currentPermission: snap.permission, mode: 'current',
  };
  const needsSource = base[0] === 'decision' && base[1] === 1 && base[6][1] === 'inspect-latch';
  const source = needsSource ? sourceFromRoot(snap.reader, cap, snap.catalogue) : null;
  const scene2 = base[0] === 'decision' && base[1] >= 2 ? await loadScene2(tx, ownerId, snap.reader, cap[6][0]) : null;
  const used = new Set(snap.used);
  const selection = selectStagePlan({ reader: snap.reader, ctx, capture, effective, ids, usedIds: used, source, scene2, storedChoices });
  return { selection, existing };
}

function sameRetained(row: typeof fxCustody.$inferSelect, s: Selection): boolean {
  return row.stageCanonical === s.stage.canonical && row.stageSha === s.stage.sha256 && row.planCanonical === s.plan.canonical &&
    row.planSha === s.plan.sha256 && row.planId === s.stage.value[7][0] && row.stageId === s.stage.value[6];
}

/** planStage(tx, ctx): derive and prevalidate before the budget charge. No lock, no write, no allocation on replay. */
export async function planStage(tx: Transaction, ctx: TxContext): Promise<PortResult<StagePlan>> {
  const { binding, capture } = bindingOf(tx, ctx);
  const d = await derive(tx, binding, capture, null);
  if (d.selection.status === 'refused') return { status: 'refused', reason: d.selection.reason };
  if (d.existing !== null && !sameRetained(d.existing, d.selection.value)) return fail('corrupt-retained');
  return { status: 'ok', value: { stage: d.selection.value.stage, plan: d.selection.value.plan } };
}

/** reserveStage(tx, ctx, plan): in-memory only; exact IDs reserved, nothing persisted. */
export async function reserveStage(tx: Transaction, ctx: TxContext, plan: StagePlan): Promise<PortResult<StageReservation>> {
  const { capture } = bindingOf(tx, ctx);
  const r = reserveFromPlan(capture, plan);
  const set = reservations.get(tx) ?? new WeakSet<object>();
  set.add(r);
  reservations.set(tx, set);
  return { status: 'ok', value: r };
}

/**
 * insertStage(tx, ctx, reservation): persist the single fx_custody row only after the operation FK exists, with
 * the identical plan re-derived from the same locked rows. An existing exact stage returns read-only equal; any
 * difference is `corrupt-retained`. No new authority lock; no external effect.
 */
export async function insertStage(tx: Transaction, ctx: TxContext, reservation: StageReservation): Promise<PortResult<StageReservation>> {
  const { binding, capture } = bindingOf(tx, ctx);
  if (reservations.get(tx)?.has(reservation) !== true) return fail('refused-shape');
  const op = await lookupOperationById(tx, binding.operation.ownerId, binding.operation.operationId);
  if (op.status !== 'ok') return fail('refused-shape'); // the operation FK must exist first
  const ids: StageIds = {
    stageId: reservation.stage.value[6], planId: reservation.stage.value[7][0],
    fact: reservation.plan.value[7] === null ? null : { documentId: reservation.plan.value[7][0], slotId: reservation.plan.value[7][1], versionId: reservation.plan.value[7][2] },
  };
  const d = await derive(tx, binding, capture, ids);
  if (d.selection.status === 'refused') return fail('corrupt-retained'); // a prevalidated plan may not refuse now
  const locked = d.selection.value;
  if (locked.plan.canonical !== reservation.plan.canonical || locked.plan.sha256 !== reservation.plan.sha256 ||
    locked.stage.canonical !== reservation.stage.canonical || locked.stage.sha256 !== reservation.stage.sha256) return fail('corrupt-retained');
  if (d.existing !== null) {
    if (!sameRetained(d.existing, locked)) return fail('corrupt-retained');
    return { status: 'ok', value: reservation };
  }
  await db(tx).insert(fxCustody).values({
    operationId: binding.operation.operationId, ownerId: binding.operation.ownerId,
    stageId: reservation.stage.value[6], stageCanonical: reservation.stage.canonical, stageSha: reservation.stage.sha256,
    planId: reservation.stage.value[7][0], planCanonical: reservation.plan.canonical, planSha: reservation.plan.sha256,
    stageState: 'open', fence: 0, effectState: 'none',
  });
  return { status: 'ok', value: reservation };
}

export const stagePorts = { planStage, reserveStage, insertStage } as const;
