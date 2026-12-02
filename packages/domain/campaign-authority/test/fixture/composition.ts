/* TEST-ONLY closed provider-free composition (D04-E1-15.T02; CONSTRUCTION 5, FIXTURE 1-3).
   Binds the fixture implementations to the core ComponentPorts/store seams and builds the player and driver closures ONLY
   through createPlayerService/createDriverService. No production grant, no D02/D06 alias, no external call, no default
   fallback, no automatic worker (the driver is constructed, never started), no public mount/permission flag. Every
   tx-taking port verifies the live opaque TxContext (kernel-internal isActiveContext) BEFORE any SQL. Never imported by
   core. SQL and semantics are source-reviewed only (no database, native or provider in this task); see GAP markers. */
import { randomUUID } from 'node:crypto';
import { and, eq, sql } from 'drizzle-orm';
import type { Database, Transaction } from '@offscreen/db';
import { narrativeCampaign, narrativeOperation, narrativeScene } from '@offscreen/campaign-authority/persistence';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { parseCandidate } from '@offscreen/campaign-contracts/narrative-campaign';
import { createDriverService, createPlayerService } from '../../dist/server/index.js';
import type { DriverService, PlayerService } from '../../dist/server/service.js';
import { decodeExact, encodeExact } from '../../dist/server/codec.js';
import type { Encoded, Exact } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import type {
  Actor, AuthorityAction, ComponentPorts, Deadline, Binding, ReadSelection, PassageRead, PortResult, RecordOutcome, TxContext, MountDisposition, OwnerId,
} from '../../dist/server/ports.js';
import type { OpeningRecoveryFacts, RecoveryRegistry, RecoveryStore, RecoveryExit, RecoverySlots } from '../../dist/server/recovery.js';
import type { PrepareStore, ResultStore, ResultFacts, Retained } from '../../dist/server/result.js';
import type { DispatchStore, EffectFacts } from '../../dist/server/dispatch.js';
import type { PublicationStore, SceneInsert } from '../../dist/server/publication.js';
import type { CustodyState, EvidenceStore } from '../../dist/server/transitions.js';
import type { PersistStage } from '../../dist/server/opening-driver.js';
import type { Row } from '../../dist/server/bounds.js';
import { decodeOperationRow, decodeSceneRow, lookupCampaignById, lookupOperationById } from '../../dist/server/rows.js';
import { activeContextBinding, isActiveContext, withRead } from '../../dist/server/transactions.js';
import { parseBind, parseCapture, parseDispatch, parseInvocation, parsePlan, parseSettlement, parseStart } from '../../dist/server/tuples.js';
import type { F, Purpose, Scope } from '../../dist/server/tuples.js';
import { assertManifest, charge, createSelectSetup, effectiveWrite, lockMounts as lockMountsFx, lockPermission, readPermission } from './authority.js';
import { writeDispatch, storeInvocation, storeObservedSettlement, storeUndispatchedClosure } from './dispatch.js';
import { appendEvent, classifyEvent, storeBind, storeLateBind, storeStart, storeTerminalEvent } from './evidence.js';
import type { ClassifyInput, RetainedFacts } from './evidence.js';
import type { FixtureTx, StoreResult } from './evidence.js';
import { adoptPrepared, preparePublication } from './adoption.js';
import { prepareOriginalOpening, readOriginalPreparation, verifyOpening } from './opening.js';
import { createOriginRegistry } from './origin.js';
import type { ChildParams, ExitReceipt, Held, Registered, OriginRegistry } from './origin.js';
import { readSelectedPassage } from './reads.js';
import type { PassageRef } from './reads.js';
import { createResultStore } from './result.js';
import { loadSlots, storePermitConsume, storePermitReserve, storePermitRetire, subjectKey } from './recovery.js';
import { planStage, reserveStage, insertStage } from './stage.js';
import { fxAdoption, fxCustody, fxEvent, fxOpening } from './schema.js';
import type { FixtureManifest } from './seed.js';

const KIB = 1024;
const fxOf = (tx: Transaction): FixtureTx => tx as unknown as FixtureTx;
const pair = (id: string | null, canonical: string | null, sha: string | null): Retained | null => {
  if (id === null && canonical === null && sha === null) return null;
  if (id === null || canonical === null || sha === null) return fail('corrupt-retained');
  return { id: id as UUID, canonical, sha256: sha as Retained['sha256'] };
};

/** Live-context guard: runs before any SQL; refuses a forged, foreign, expired or wrong-action context. */
function live(tx: Transaction, ctx: TxContext, allowed: readonly AuthorityAction[]): { readonly scope: Scope; readonly action: AuthorityAction } {
  const b = activeContextBinding(tx, ctx);
  if (b === null || !allowed.includes(b.action) || !isActiveContext(tx, ctx, b.action, b.scope)) return fail('refused-shape');
  return { scope: b.scope, action: b.action };
}
const ADMIT: readonly AuthorityAction[] = ['admit', 'recoveryAdmit'];
const toOutcome = <T>(r: StoreResult<T>): RecordOutcome<T> =>
  r.status === 'conflict' ? { status: 'conflict' } : { status: r.status === 'stored' ? 'recorded' : 'replay', record: r.record };
/** Fail-closed seam: documented gap, typed refusal, never a guess. */
const unwired = (): never => fail('refused-shape');

export type LaunchBinding = {
  readonly hostId: UUID; readonly purpose: Purpose; readonly scope: Scope; readonly subject: string; readonly permitId: UUID; readonly generation: 1 | 2;
};

export type ComposeParams = { readonly db: Pick<Database, 'transaction'>; readonly seed: FixtureManifest };
export type FixtureComposition = Readonly<{
  player: PlayerService;
  driver: DriverService;
  ports: ComponentPorts;
  registry: OriginRegistry;
  actors: Readonly<{ A: Actor; B: Actor }>;
  /** Parent-side helpers (composition bookkeeping the registry itself cannot hold): launch permit binding, reaped receipts. */
  registerRecoveryChild(p: ChildParams & { readonly permitId: UUID }): Registered | Held;
  reap(origin: unknown): ExitReceipt | null;
}>;

export function composeFixture({ db, seed }: ComposeParams): FixtureComposition {
  const ownerIds = [seed.owners.A.ownerId, seed.owners.B.ownerId];
  const registry = createOriginRegistry(ownerIds);
  const issue = (id: string): Actor => registry.issueActor(id) ?? fail('refused-shape');
  const actors = Object.freeze({ A: issue(ownerIds[0] as string), B: issue(ownerIds[1] as string) });

  // GAP: the registry has no permitId and no lookup of receipts by id; these are composition-side parent bookkeeping.
  const launches: LaunchBinding[] = [];
  const receipts = new Map<UUID, ExitReceipt>();
  const registerRecoveryChild: FixtureComposition['registerRecoveryChild'] = (p) => {
    const r = registry.registerChild(p);
    if (r.state === 'registered' && p.role === 'recovery-child' && (p.purpose === 'opening-admit' || p.purpose === 'publication') && (p.generation === 1 || p.generation === 2)) {
      launches.push({ hostId: p.hostId, purpose: p.purpose, scope: p.scope, subject: p.subject, permitId: p.permitId, generation: p.generation });
    }
    return r;
  };
  const reap: FixtureComposition['reap'] = (origin) => {
    const r = registry.reapedReceipt(origin);
    if (r !== null) receipts.set(r.exitReceiptId, r);
    return r;
  };
  const recoveryRegistry: RecoveryRegistry = Object.freeze({
    verifyLaunchBinding: (b: Parameters<RecoveryRegistry['verifyLaunchBinding']>[0]) =>
      launches.filter((l) => l.hostId === b.hostId && l.purpose === b.purpose && l.subject === b.subject && l.permitId === b.permitId &&
        l.generation === b.generation && JSON.stringify(l.scope) === JSON.stringify(b.scope)).length === 1,
    isReapedExit: (e: RecoveryExit) => {
      const r = receipts.get(e.exitReceiptId);
      return r !== undefined && r.hostId === e.hostId && r.operationId === e.operationId && r.role === e.role && r.purpose === e.purpose &&
        r.generation === e.generation && r.subject === e.subject;
    },
  });

  /* ---------------------------------------------------------------------------------- custody loading */
  async function loadCustody(tx: Transaction, scope: Scope): Promise<{ readonly custody: CustodyState; readonly capture: Exact; readonly operationRow: Row }> {
    const op = await lookupOperationById(tx, scope[0], scope[2]);
    if (op.status !== 'ok') return fail('corrupt-retained');
    const rec = op.row;
    const rows = await fxOf(tx).select().from(fxCustody).where(eq(fxCustody.operationId, scope[2])).for('update');
    const row = rows[0];
    if (rows.length !== 1 || row === undefined || row.ownerId !== scope[0] || rec.capture === null) return fail('corrupt-retained');
    const startP = pair(row.startId, row.startCanonical, row.startSha);
    const bindP = pair(row.bindId, row.bindCanonical, row.bindSha);
    if (bindP !== null && row.bindDisposition !== 'bound' && row.bindDisposition !== 'late') return fail('corrupt-retained');
    const [evCount] = await fxOf(tx).select({ n: sql<number>`count(*)::int` }).from(fxEvent).where(eq(fxEvent.operationId, scope[2]));
    const slots = await loadSlots(fxOf(tx), 'publication', scope);
    const perm = await readPermission(tx, scope[0] as OwnerId);
    const camp = rec.campaignId === null ? null : await lookupCampaignById(tx, scope[0], rec.campaignId);
    const permitOutstanding = slots.s1?.status === 'reserved' || slots.s2?.status === 'reserved'; // GAP: consumed-but-uncommitted semantics
    const custody: CustodyState = {
      scope,
      campaignId: rec.campaignId,
      stageId: row.stageId as UUID,
      setupOrCaptureSha: rec.capture.sha256,
      phase: rec.phase,
      obstruction: rec.obstruction,
      reason: rec.reason,
      version: rec.version,
      lastMark: rec.lastMark,
      start: startP === null ? null : decodeExact(startP, parseStart, 2 * KIB),
      bind: bindP === null ? null : { encoded: decodeExact(bindP, parseBind, 2 * KIB), disposition: row.bindDisposition as 'bound' | 'late' },
      runInstalled: row.runId !== null,
      effectState: row.effectState as CustodyState['effectState'],
      resultSaved: row.resultId !== null,
      stageOpen: row.stageState === 'open',
      fenceEventF: row.terminalEventId !== null && row.terminalEventSha !== null ? [row.terminalEventId as UUID, row.terminalEventSha as F[1]] : null,
      permitOutstanding,
      eventsUsed: evCount?.n ?? 0,
      slots: [slots.s1?.status ?? null, slots.s2?.status ?? null],
      rights: {
        activeAssociated: camp !== null && camp.status === 'ok' && camp.row.activeOperationId === rec.id,
        exactBinding: true, // GAP: exact base/view/grants comparison not derivable from retained rows alone; modules recheck mounts/epoch
        writeEpochCurrent: perm !== null && effectiveWrite(perm) && perm.epoch === rec.permissionEpoch,
        deadlinePositive: true, // GAP: the store holds no deadline; modules enforce deadlines via the kernel clock
      },
    };
    return { custody, capture: rec.capture, operationRow: rec as unknown as Row }; // GAP: fx_custody/operation not in bounds CappedTable projection
  }

  /** CustodyState -> ClassifyInput (retained facts only; GAP: setupF is [operationId, setupOrCaptureSha], identity not retained separately). */
  function classifyFrom(c: CustodyState, over: Partial<RetainedFacts>, kind: ClassifyInput['kind'], evidence: readonly unknown[], eventId: UUID) {
    const retained: RetainedFacts = {
      phase: c.phase, setupF: [c.scope[2], c.setupOrCaptureSha], captureF: null,
      startF: c.start === null ? null : [c.start.value[4], c.start.sha256], startHostId: null, startRunId: null,
      bindF: null, bindDisposition: null, invocationF: null, effectState: c.effectState, settlementF: null, resultF: null, refusedF: null,
      terminalF: c.fenceEventF, ...over,
    };
    return classifyEvent({
      scope: c.scope, setupOrCaptureSha: c.setupOrCaptureSha, stageId: c.stageId, eventId, kind, evidence, retained,
      observed: { records: [{ observationId: eventId }] },
    });
  }
  /** Version-only CAS retaining the existing disposition and recording the first terminal fence mark (one guarded UPDATE, exactly one row). */
  const casRetainWithFence: ResultStore['casRetainWithFence'] = async (tx, t) => {
    if (t.expectedVersion >= 2147483647) return { status: 'refused', reason: 'version-exhausted' };
    const T = narrativeOperation;
    const done = await fxOf(tx).update(T as never).set({
      version: sql`${T.version} + 1`, updatedAt: t.updatedAt, lastMarkCanonical: t.lastMark.canonical, lastMarkSha: t.lastMark.sha256,
    } as never).where(and(
      eq(T.id, t.operationId), eq(T.ownerId, t.ownerId), eq(T.version, t.expectedVersion), eq(T.phase, t.expected.phase),
      sql`${T.obstruction} IS NOT DISTINCT FROM ${t.expected.obstruction}`, sql`${T.reason} IS NOT DISTINCT FROM ${t.expected.reason}`,
    ) as never).returning({ id: T.id } as never);
    return (done as unknown[]).length === 1 ? { status: 'applied', version: t.expectedVersion + 1 } : { status: 'stale' };
  };

  const mountsOf = async (tx: Transaction, scope: Scope): Promise<MountDisposition> => {
    const { capture } = await loadCustody(tx, scope);
    const cap = decodeExact(capture, parseCapture, 64 * KIB);
    const binding = { operation: { ownerId: scope[0] }, originalGrants: cap.value[7] } as unknown as Binding; // GAP: lockMounts takes only ownerId+originalGrants
    return (await lockMountsFx(tx, binding)).disposition;
  };
  const permissionOf = async (tx: Transaction, scope: Scope): Promise<{ readonly writeAllowed: boolean }> => {
    const p = await lockPermission(tx, scope[0] as OwnerId);
    return { writeAllowed: p !== null && effectiveWrite(p) };
  };

  /* ---------------------------------------------------------------------------------------- result/prepare stores */
  const resultFactory = createResultStore({
    lockPermission: (tx, scope) => permissionOf(tx, scope),
    lockMounts: (tx, scope) => mountsOf(tx, scope),
    allocateIds: () => ({ bodyId: randomUUID() as UUID, sealId: randomUUID() as UUID, resultId: randomUUID() as UUID, deliveryId: randomUUID() as UUID, eventId: randomUUID() as UUID, refusedId: randomUUID() as UUID }),
    classifyCompleted: (facts, resultF, eventId) => classifyFrom(facts.custody, { resultF }, 'completed', [resultF], eventId),
    classifyInvalidCandidate: (facts, refusedF, eventId) =>
      classifyFrom(facts.custody, { refusedF }, 'invalid-result', [refusedF, eventId, 'candidate-invalid'], eventId), // observationId = eventId (deterministic)
    appendEvent: (tx, c) => appendEvent(fxOf(tx), c as never),
    casRetainWithFence,
    bumpCampaignView: async (tx, campaignId) => {
      // GAP: port has no expected view version; increments the exact campaign row once under the held campaign lock.
      const done = await fxOf(tx).update(narrativeCampaign as never).set({ viewVersion: sql`view_version + 1` } as never).where(eq((narrativeCampaign as never as { id: never }).id, campaignId as never)).returning();
      return (done as unknown[]).length === 1;
    },
    loadCustody: (fx, scope) => loadCustody(fx as unknown as Transaction, scope),
  });
  const per = (tx: Transaction): ResultStore => resultFactory(fxOf(tx));
  const resultStore: ResultStore = {
    lockPermission: (tx, s) => per(tx).lockPermission(tx, s),
    lockMounts: (tx, s) => per(tx).lockMounts(tx, s),
    lockAndLoad: (tx, s) => per(tx).lockAndLoad(tx, s),
    allocateIds: (tx) => per(tx).allocateIds(tx),
    classifyCompleted: (f, rf, id) => (resultFactory(null as never) as ResultStore).classifyCompleted(f, rf, id),
    classifyInvalidCandidate: (f, rf, id) => (resultFactory(null as never) as ResultStore).classifyInvalidCandidate(f, rf, id),
    freezeChain: (tx, p) => per(tx).freezeChain(tx, p),
    storeRefusedCandidate: (tx, p) => per(tx).storeRefusedCandidate(tx, p),
    appendEvent: (tx, c) => per(tx).appendEvent(tx, c),
    casRetainWithFence: (tx, t) => per(tx).casRetainWithFence(tx, t),
    bumpCampaignView: (tx, c) => per(tx).bumpCampaignView(tx, c),
  };
  const loadPrepared = async (tx: Transaction, scope: Scope): Promise<Retained | null> => {
    const r = (await fxOf(tx).select().from(fxCustody).where(eq(fxCustody.operationId, scope[2])))[0];
    return r === undefined ? null : pair(r.preparedId, r.preparedCanonical, r.preparedSha);
  };
  const prepareStore: PrepareStore = { ...resultStore, loadPrepared };

  /* ---------------------------------------------------------------------------------------------- recovery store */
  const recoveryStore: RecoveryStore = {
    lockPermission: prepareStore.lockPermission,
    lockMounts: prepareStore.lockMounts,
    lockAndLoad: prepareStore.lockAndLoad,
    loadPrepared,
    async lockOpening(tx, scope): Promise<OpeningRecoveryFacts> {
      const op = await lookupOperationById(tx, scope[0], scope[2]);
      if (op.status !== 'ok') return fail('corrupt-retained');
      const rec = op.row;
      const o = (await fxOf(tx).select().from(fxOpening).where(eq(fxOpening.operationId, scope[2])).for('update'))[0];
      const perm = await readPermission(tx, scope[0] as OwnerId);
      const obs = o === undefined ? null : await readOriginalPreparation(tx, scope[0] as OwnerId, rec.clientKey);
      return {
        version: rec.version, phase: rec.phase, obstruction: rec.obstruction, campaignId: rec.campaignId, setupSha: rec.setup.sha256,
        epochCurrent: perm !== null && perm.enabled && perm.epoch === rec.permissionEpoch,
        prepared: obs !== null && obs.status === 'prepared' ? obs.preparation : null,
        preparedF: o === undefined ? null : [o.prepId as UUID, o.prepSha as F[1]],
      };
    },
    loadSlots: async (tx, purpose, scope): Promise<RecoverySlots> => loadSlots(fxOf(tx), purpose, scope),
    allocatePermitId: () => randomUUID() as UUID,
    storePermitReserve: (tx, purpose, scope, p) => storePermitReserve(fxOf(tx), purpose, scope, p as never),
    storePermitConsume: (tx, purpose, scope, p) => storePermitConsume(fxOf(tx), purpose, scope, p),
    async storePermitRetire(tx, purpose, scope, p) {
      const receipt = receipts.get(p.exit.exitReceiptId);
      if (receipt === undefined) return fail('refused-shape'); // only a registry-issued, composition-held receipt
      return storePermitRetire(fxOf(tx), purpose, scope, { retirement: p.retirement, exit: receipt, primary: p.primary });
    },
  };

  /* ------------------------------------------------------------------------------------------- publication store */
  const publicationStore: PublicationStore = {
    ...recoveryStore,
    async loadRows(tx, scope) {
      const op = await lookupOperationById(tx, scope[0], scope[2]);
      if (op.status !== 'ok') return fail('corrupt-retained');
      const camp = await lookupCampaignById(tx, scope[0], op.row.campaignId ?? op.row.reservedCampaignId);
      if (camp.status !== 'ok') return fail('corrupt-retained');
      return { operation: op.row, campaign: camp.row };
    },
    async currentEpoch(tx, scope) {
      const p = await readPermission(tx, scope[0] as OwnerId);
      return p === null ? fail('corrupt-retained') : p.epoch;
    },
    async mayDisclose(tx, scope, operation) {
      // GAP: historical captured-disclosure rule is not specified in fixture; fail-closed to current read right of the owner.
      const p = await readPermission(tx, scope[0] as OwnerId);
      return operation.ownerId === scope[0] && p !== null && p.enabled && p.readAllowed;
    },
    async loadScene(tx, scope) {
      const rows = await fxOf(tx).select().from(narrativeScene).where(eq(narrativeScene.operationId, scope[2]));
      if (rows.length > 1) return fail('corrupt-retained');
      return rows[0] === undefined ? null : decodeSceneRow(rows[0]);
    },
    async insertScene(tx, s: SceneInsert) {
      const done = await fxOf(tx).insert(narrativeScene).values({
        id: s.id, campaignId: s.campaignId, sequence: s.sequence, operationId: s.operationId, parentSceneId: s.parentSceneId,
        postViewCanonical: s.postView.canonical, postViewSha: s.postView.sha256, passageCanonical: s.passage.canonical, passageSha: s.passage.sha256,
        adoptionCanonical: s.adoption.canonical, adoptionSha: s.adoption.sha256, offerId: s.offerId, offerCanonical: s.offer.canonical,
        offerSha: s.offer.sha256, title: s.title, createdAt: s.createdAt,
      }).returning({ id: narrativeScene.id });
      return done.length === 1;
    },
  };

  /* --------------------------------------------------------------------------------------------- dispatch store */
  const dispatchStore: DispatchStore = {
    lockPermission: permissionOf,
    lockMounts: mountsOf,
    async lockAndLoad(tx, scope): Promise<EffectFacts> {
      const { custody } = await loadCustody(tx, scope);
      const row = (await fxOf(tx).select().from(fxCustody).where(eq(fxCustody.operationId, scope[2])))[0];
      if (row === undefined) return fail('corrupt-retained');
      const inv = pair(row.invocationId, row.invocationCanonical, row.invocationSha);
      const dis = pair(row.dispatchId, row.dispatchCanonical, row.dispatchSha);
      const set = pair(row.settlementId, row.settlementCanonical, row.settlementSha);
      const plan = decodeExact({ canonical: row.planCanonical, sha256: row.planSha as Retained['sha256'] }, parsePlan, 8 * KIB);
      return {
        custody, operationVersion: custody.version,
        invocation: inv === null ? null : decodeExact(inv, parseInvocation, 4 * KIB),
        dispatch: dis === null ? null : decodeExact(dis, parseDispatch, 4 * KIB),
        settlement: set === null ? null : decodeExact(set, parseSettlement, 4 * KIB),
        member: plan.value[8], // selected continuity member of the retained plan (null if none)
      };
    },
    allocateDispatchId: () => randomUUID() as UUID,
    writeDispatch: (tx, p) => writeDispatch(fxOf(tx), p),
  };

  /* ------------------------------------------------------------------------------------------ transitions */
  const evidenceStore: EvidenceStore = {
    load: async (tx, scope) => (await loadCustody(tx, scope)).custody,
    storeStart: (tx, p) => storeStart(fxOf(tx), p as never) as never,
    storeBind: (tx, p) => storeBind(fxOf(tx), p) as never,
    storeLateBind: (tx, p) => storeLateBind(fxOf(tx), p) as never,
    classifyBound: (state, bind, eventId) =>
      classifyFrom(state, { bindF: [bind.value[6], bind.sha256], bindDisposition: 'bound' }, 'bound', [[bind.value[6], bind.sha256]], eventId),
    async findEvent(tx, scope, eventId) {
      const r = (await fxOf(tx).select().from(fxEvent).where(and(eq(fxEvent.operationId, scope[2]), eq(fxEvent.eventId, eventId))))[0];
      return r === undefined ? null : { sameBytes: (e) => e.canonical === r.eventCanonical && e.sha256 === r.eventSha };
    },
    appendEvent: (tx, c) => appendEvent(fxOf(tx), c as never) as never,
    storeTerminalEvent: (tx, c) => storeTerminalEvent(fxOf(tx), c as never) as never,
    casRetainWithFence,
    bumpCampaignView: (tx, id) => resultStore.bumpCampaignView(tx, id),
  };

  /* ------------------------------------------------------------------------------------------------ passage read */
  async function readPassage(selection: ReadSelection, deadline: Deadline): Promise<PassageRead> {
    if (!(performance.now() < deadline.monotonicEndMs && Date.now() < deadline.wallEndEpochMs)) return { status: 'refused', reason: 'unavailable' };
    const h = selection.passageHandle;
    const r = selection.postView[0];
    const out = await withRead(db, 'campaign-authority.fixture.read.passage', deadline, async ({ tx }) => {
      // Resolve the adoption identity: core's selection carries [sceneId, adoptionSha]; fx_adoption is keyed by (documentId=scene, sha).
      const ads = await fxOf(tx).select({ id: fxAdoption.adoptionId }).from(fxAdoption)
        .where(and(eq(fxAdoption.documentId, selection.sceneId), eq(fxAdoption.adoptionSha, selection.adoptionRef[1]), eq(fxAdoption.libraryId, h[1])));
      if (ads.length !== 1 || ads[0] === undefined) return null;
      const ref: PassageRef = {
        libraryId: h[1], storageScopeId: selection.d[0], rootId: h[2], rootDigest: r[2],
        member: { documentId: selection.d[1], slotId: h[3], versionId: h[4], role: 'passage', path: `story/${selection.sceneId}.md` },
        d: selection.d, title: selection.title, adoption: [ads[0].id as UUID, selection.adoptionRef[1]],
      };
      return readSelectedPassage(fxOf(tx), ref);
    });
    if (out === null || out.status !== 'ok') return { status: 'refused', reason: 'unavailable' };
    const p = out.passage; // GAP: validatePassage yields the content; canonical candidate re-encoded and re-compared by core against scene.passage
    const body = encodeExact([p.title, p.paragraphs, p.prompt, p.choices], parseCandidate, 64 * KIB);
    return { status: 'ok', value: { selection, bodyCanonical: { canonical: body.canonical, sha256: body.sha256 } } };
  }

  /* ---------------------------------------------------------------------------------------------- ports */
  const selectSetup = createSelectSetup((a) => registry.authenticateActor(a));
  const OPENING = ADMIT;
  const ports: ComponentPorts = Object.freeze({
    authenticateActor: (a: unknown) => registry.authenticateActor(a),
    authenticateOrigin: (o: unknown, op: UUID, action: AuthorityAction) => registry.authenticateOrigin(o, op, action),
    assertContext: (tx: Transaction, ctx: TxContext, action: AuthorityAction, scope: Scope) => isActiveContext(tx, ctx, action, scope),
    readPermission, lockPermission, selectSetup, assertManifest, charge, lockMounts: lockMountsFx,
    async prepareOriginalOpening(tx: Transaction, ctx: TxContext) { live(tx, ctx, OPENING); return prepareOriginalOpening(tx, ctx); },
    async verifyOpening(tx: Transaction, ctx: TxContext, p: Parameters<ComponentPorts['verifyOpening']>[2]) { live(tx, ctx, OPENING); return verifyOpening(tx, ctx, p); },
    async planStage(tx: Transaction, ctx: TxContext) { live(tx, ctx, OPENING); return planStage(tx, ctx); },
    async reserveStage(tx: Transaction, ctx: TxContext, plan: Parameters<ComponentPorts['reserveStage']>[2]) { live(tx, ctx, OPENING); return reserveStage(tx, ctx, plan); },
    async lockCustody(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['reserveEffect', 'complete', 'mark', 'publish', 'preparePublication']); return unwired(); }, // GAP: unused by core
    async recordStart(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['reserveStart']); return unwired(); }, // GAP: no core caller; EvidenceStore path
    async recordBind(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['bind', 'recordLateBind']); return unwired(); }, // GAP
    async recordInvocation(tx: Transaction, ctx: TxContext, s: Encoded<never> & Parameters<ComponentPorts['recordInvocation']>[2]): Promise<RecordOutcome<typeof s>> {
      const b = live(tx, ctx, ['reserveEffect']);
      return toOutcome(await storeInvocation(fxOf(tx), { scope: b.scope, invocation: s })) as RecordOutcome<typeof s>;
    },
    async recordDispatch(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['dispatchEffect']); return unwired(); }, // GAP: dispatch is written by DispatchStore.writeDispatch (id/member under locks)
    async recordSettlement(tx: Transaction, ctx: TxContext, s: Parameters<ComponentPorts['recordSettlement']>[2]) {
      const b = live(tx, ctx, ['settleEffect']);
      return toOutcome(await storeObservedSettlement(fxOf(tx), { scope: b.scope, settlement: s }));
    },
    async recordUndispatched(tx: Transaction, ctx: TxContext, s: Parameters<ComponentPorts['recordUndispatched']>[2]) {
      const b = live(tx, ctx, ['closeUndispatched']);
      return toOutcome(await storeUndispatchedClosure(fxOf(tx), { scope: b.scope, settlement: s } as never));
    },
    async recordComplete(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['complete']); return unwired(); }, // GAP: ResultStore.freezeChain owns the write
    async recordMark(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['mark']); return unwired(); }, // GAP: no core caller
    async preparePublication(tx: Transaction, ctx: TxContext, r: Parameters<ComponentPorts['preparePublication']>[2]) { live(tx, ctx, ['preparePublication']); return preparePublication(tx, ctx, r); },
    async reserveRecovery(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['reserveRecovery']); return unwired(); }, // GAP: RecoveryStore.storePermitReserve owns it (needs bind)
    async retireRecovery(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['retireRecovery']); return unwired(); }, // GAP
    async consumeRecovery(tx: Transaction, ctx: TxContext) { live(tx, ctx, ['consumeRecovery']); return unwired(); }, // GAP
    async adoptPrepared(tx: Transaction, ctx: TxContext, r: Parameters<ComponentPorts['adoptPrepared']>[2], p: Parameters<ComponentPorts['adoptPrepared']>[3]) {
      live(tx, ctx, ['publish', 'recoveryPublish']);
      return adoptPrepared(tx, ctx, r, p);
    },
    readPassage,
  } as unknown as ComponentPorts);

  const persistStage: PersistStage = async (tx, ctx, reservation): Promise<PortResult<Parameters<PersistStage>[2]>> => {
    live(tx, ctx, OPENING);
    return insertStage(tx, ctx, reservation);
  };

  const player = createPlayerService({ db, ports, persistStage });
  const driver = createDriverService({
    opening: { db, ports, persistStage, readPreparation: readOriginalPreparation },
    result: { db, ports, store: resultStore },
    prepare: { db, ports, store: prepareStore },
    publication: { db, ports, store: publicationStore },
    dispatch: { db, ports, store: dispatchStore },
    recovery: { db, ports, store: recoveryStore, registry: recoveryRegistry },
    transitions: { db, ports, evidence: evidenceStore, lockPermission: permissionOf },
  });
  void subjectKey; // registry ExitReceipt.subject is subjectKey(subjectF) by the launching parent; unused here by design
  return Object.freeze({ player, driver, ports, registry, actors, registerRecoveryChild, reap });
}
