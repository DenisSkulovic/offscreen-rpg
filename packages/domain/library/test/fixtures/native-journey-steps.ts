/**
 * LIB-E1-12 R12-10a: typed executors for journey steps 'w1-w2-q1-authoring' and 'two-campaigns-pinned'. Every observation is read back
 * from SQL / the public mission facade through the shared seed lifecycle; nothing is a literal success. SOURCE ONLY until a native run.
 * Retained identities live in the plain, JSON-serializable `JourneyState` (derivable from SQL later); the live objects the
 * following steps need within one worker are kept apart in `JourneyLive` and are never part of a checkpoint.
 */
import type { ArtifactRef, UUID } from '@offscreen/library/contracts';
import type { JourneyStepContext, JourneyStepId, JourneyStepResult } from './native-journey.js';
import type { AdmittedReference, OpenedMission, ReservedOpening, SeedLifecycle } from './native-seeds.js';
import { seedUuid } from './native-seeds.js';
import { decodeNativeError } from './native-errors.js';

/** HOLD (not FAIL): a required readback/seed/observation was absent, so no verdict can be given. */
export class JourneyStepHold extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'JourneyStepHold'; this.code = code; }
}

export type JourneyLifecycle = Pick<SeedLifecycle,
  'nonce' | 'preflightCollections' | 'reserveReference' | 'admitReference' | 'reserveOpening' | 'openMission' | 'list' | 'withSession'
  | 'invoke' | 'consult' | 'authorizedRead' | 'prepareScene' | 'publishPrepared'>;

type ReleaseIds = Readonly<{ releaseId: string; rootId: string; digest: string; libraryId: string; ordinal: number; scopeId: string }>;
export type JourneyState = Readonly<{
  caseId: string;
  w1?: ReleaseIds; w2?: ReleaseIds; q1?: ReleaseIds;
  /** Exact W1 member revisions read back after W1, compared again after W2 and after the campaigns. */
  w1Members?: readonly Readonly<{ path: string; revisionId: string; generation: string }>[];
  campaignA?: Readonly<{ campaignId: string; sceneId: string; storyScopeId: string; attachmentSetId: string; viewDigestSource: string; operationId: string }>;
  campaignB?: Readonly<{ campaignId: string; sceneId: string; storyScopeId: string; attachmentSetId: string; viewDigestSource: string; operationId: string }>;
  /** O1 private-stage identities (all re-derivable from library_stage / library_active_artifact / fixture_invocation). */
  o1?: Readonly<{
    stageId: string; stageIdB: string; scratchArtifactId: string; candidateArtifactId: string; candidateVersionId: string; candidateRevisionId: string;
    consultationId: string; invocationCount: number; fence: number; siblingRefusalCode: string; candidateTargetPath: string;
  }>;
  /** Seal/prepare/adopt identities and exact digests/fences captured from SQL. */
  adopt?: Readonly<{
    stageId: string; sceneId: string; fence: number; bodyDigest: string; sealId: string; sealDigest: string; resultDigest: string; preparedId: string;
    preparedDigest: string; receiptId: string; receiptDigest: string; preparationId: string; passageSlotId: string; preView: string; postView: string; sequence: number;
  }>;
}>;
export type JourneyLive = {
  w1?: AdmittedReference; w2?: AdmittedReference; q1?: AdmittedReference;
  openA?: OpenedMission; openB?: OpenedMission;
  /** The A candidate ref (live copy; the JSON identities are in state.o1). */
  candidateA?: ArtifactRef;
};
export type JourneyStore = { state: JourneyState; live: JourneyLive };
export const createJourneyStore = (caseId = 'journey'): JourneyStore => ({ state: { caseId }, live: {} });

type Executor = (ctx: JourneyStepContext) => Promise<JourneyStepResult>;
const pin = (r: AdmittedReference): ReleaseIds =>
  ({ releaseId: r.releaseId, rootId: r.rootId, digest: r.digest, libraryId: r.libraryId, ordinal: r.ordinal, scopeId: r.reserved.scope.scopeId });
const byPath = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);
const sorted = (xs: readonly string[]): string[] => [...xs].sort(byPath);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

type Q = (text: string, values?: readonly unknown[]) => Promise<readonly Record<string, unknown>[]>;
async function sql<T>(lc: JourneyLifecycle, label: string, run: (q: Q) => Promise<T>): Promise<T> {
  return lc.withSession(label, (s) => run(async (t, v) => (await s.query(t, v)).rows as readonly Record<string, unknown>[]));
}
const need = (rows: readonly Record<string, unknown>[], code: string): Record<string, unknown> => {
  const r = rows[0];
  if (r === undefined) throw new JourneyStepHold(code);
  return r;
};

/** SQL readback of one release: root digest, member count, release row; the digests must equal the admitted receipt. */
async function readRelease(lc: JourneyLifecycle, label: string, r: AdmittedReference): Promise<Readonly<{ digest: string; memberCount: number; releaseRows: number; parentRoot: string | null }>> {
  return sql(lc, label, async (q) => {
    const rel = need(await q(
      `SELECT ro.digest, ro.member_count FROM library_release r JOIN library_root ro ON ro.library_id = r.library_id AND ro.ordinal = r.ordinal AND ro.id = r.root_id
        WHERE r.id = $1 AND r.library_id = $2`, [r.releaseId, r.libraryId]), `readback-missing:${label}`);
    const n = need(await q(`SELECT count(*)::int AS n FROM library_release WHERE library_id = $1`, [r.libraryId]), `readback-missing:${label}:count`);
    return { digest: String(rel.digest), memberCount: Number(rel.member_count), releaseRows: Number(n.n), parentRoot: null };
  });
}
async function readMemberRevisions(lc: JourneyLifecycle, label: string, libraryId: string, ordinal: number): Promise<readonly Readonly<{ path: string; revisionId: string; generation: string }>[]> {
  return sql(lc, label, async (q) => {
    const rows = await q(
      `SELECT s.path, v.revision_id, v.generation FROM library_member_slot s JOIN library_member_version v ON v.library_id = s.library_id AND v.slot_id = s.id
        WHERE s.library_id = $1 AND v.ordinal = $2 ORDER BY s.path`, [libraryId, ordinal]);
    if (rows.length === 0) throw new JourneyStepHold(`readback-missing:${label}`);
    return rows.map((x) => ({ path: String(x.path), revisionId: String(x.revision_id), generation: String(x.generation) }));
  });
}

export const W1_PATHS = ['world/README.md', 'world/places.md'] as const;
export const Q1_PATH = 'rules/RULES.md';
const finish = (commands: readonly string[], sqlCounts: Record<string, number>, checks: Record<string, boolean>, extra: Record<string, string | number> = {}): JourneyStepResult => ({
  commands, sqlCounts, negativeResults: checks, resourceObservations: extra, passed: Object.values(checks).every((v) => v === true) && Object.keys(checks).length > 0,
});

export function createJourneySteps(lc: JourneyLifecycle, store: JourneyStore = createJourneyStore()): Partial<Record<JourneyStepId, Executor>> {
  const caseId = store.state.caseId;
  const set = (patch: Partial<Record<keyof JourneyState, unknown>>): void => { store.state = { ...store.state, ...patch } as JourneyState; };
  const intent = (kind: string, label: string): UUID => seedUuid(lc.nonce, caseId, `${kind}:${label}:intent`);

  const authoring: Executor = async () => {
    // Scope pool: world, rules, storyA, storyB = 4 owned scopes of <= 8, one shared budget (3 of 4 reference intents).
    await lc.preflightCollections([
      ['world', intent('ref', 'world:W1')], ['rules', intent('ref', 'rules:Q1')], ['storyA', intent('story', 'storyA')], ['storyB', intent('story', 'storyB')],
    ]);
    const w1 = await lc.admitReference(await lc.reserveReference(caseId, {
      entries: [{ path: W1_PATHS[0], title: 'World', body: 'world one' }, { path: W1_PATHS[1], title: 'Places', body: 'places one' }],
    }));
    // First W1 readback BEFORE W2 exists; compared again after W2/Q1.
    const w1Members = await readMemberRevisions(lc, 'authoring-w1-members', w1.libraryId, w1.ordinal);
    const readme = w1.members.find((m) => m.path === W1_PATHS[0]);
    if (readme === undefined) throw new JourneyStepHold('seed-member-not-found');
    const w2 = await lc.admitReference(await lc.reserveReference(caseId, {
      release: 'W2', successor: { predecessor: w1, revise: [{ member: readme, title: 'World', body: 'world two' }], add: [] },
    }));
    const q1 = await lc.admitReference(await lc.reserveReference(caseId, {
      collection: 'rules', release: 'Q1', purpose: 'rules', entries: [{ path: Q1_PATH, title: 'Rules', body: 'rules one' }],
    }));
    store.live.w1 = w1; store.live.w2 = w2; store.live.q1 = q1;

    // Verified readback, all re-read from SQL after the last write.
    const r1 = await readRelease(lc, 'authoring-w1', w1);
    const r2 = await readRelease(lc, 'authoring-w2', w2);
    const rq = await readRelease(lc, 'authoring-q1', q1);
    const w2Members = await readMemberRevisions(lc, 'authoring-w2-members', w2.libraryId, w2.ordinal);
    const q1Members = await readMemberRevisions(lc, 'authoring-q1-members', q1.libraryId, q1.ordinal);
    set({ w1: pin(w1), w2: pin(w2), q1: pin(q1), w1Members });

    const w1Readme = w1Members.find((m) => m.path === W1_PATHS[0]);
    const w2Readme = w2Members.find((m) => m.path === W1_PATHS[0]);
    const checks = {
      w1TwoMarkdownMembers: sorted(w1Members.map((m) => m.path)).join() === [...W1_PATHS].join() && w1.memberCount === 2 && r1.memberCount === 2,
      w1DigestReadbackEqual: r1.digest === w1.digest,
      w2OneRevisedMember: w2Members.length === 1 && w2.delta.revised.length === 1 && w2.delta.added.length === 0 && w2.memberCount === 2 && r2.memberCount === 2,
      w2DigestReadbackEqual: r2.digest === w2.digest && w2.digest !== w1.digest,
      w2RevisedRevisionDiffers: w1Readme !== undefined && w2Readme !== undefined && w2Readme.revisionId !== w1Readme.revisionId && BigInt(w2Readme.generation) === BigInt(w1Readme.generation) + 1n,
      w2ParentIsW1Root: w2.reserved.data.parent !== null && w2.reserved.data.parent.rootId === w1.rootId && w2.ordinal === w1.ordinal + 1,
      worldHistoryTwoReleases: r2.releaseRows === 2,
      q1RuleRelease: q1.reserved.data.purpose === 'rules' && same(q1Members.map((m) => m.path), [Q1_PATH]) && rq.digest === q1.digest && rq.releaseRows === 1,
      // Old revision unaffected: W1 member revisions re-read after W2/Q1 equal the first readback.
      w1RevisionsUnchangedAfterW2: same(await readMemberRevisions(lc, 'authoring-w1-members-after', w1.libraryId, w1.ordinal), w1Members),
      scopesDistinct: new Set([w1.reserved.scope.scopeId, q1.reserved.scope.scopeId]).size === 2 && w2.reserved.scope.scopeId === w1.reserved.scope.scopeId,
    };
    return finish(['lifecycle:reserveReference/admitReference W1,W2,Q1', 'sql:readback'], {
      'library_release.world': r2.releaseRows, 'library_release.rules': rq.releaseRows, 'member_version.w1': w1Members.length, 'member_version.w2': w2Members.length, 'member_version.q1': q1Members.length,
    }, checks, { w1Digest: w1.digest, w2Digest: w2.digest, q1Digest: q1.digest, w1RootId: w1.rootId, w2RootId: w2.rootId, q1RootId: q1.rootId });
  };

  const pinned: Executor = async () => {
    const { w1, w2, q1 } = store.live;
    const st = store.state;
    if (w1 === undefined || w2 === undefined || q1 === undefined || st.w1 === undefined || st.w1Members === undefined) throw new JourneyStepHold('prior-step-state-missing');
    const oA: ReservedOpening = await lc.reserveOpening(w1, { collection: 'storyA', rules: q1 });
    const oB: ReservedOpening = await lc.reserveOpening(w2, { collection: 'storyB', rules: q1 });
    // Zero public scene before admission: counted BEFORE the admission call, by the exact scene/campaign identities.
    const scenesBefore = await sql(lc, 'pinned-scenes-before', async (q) => Number(need(await q(
      `SELECT count(*)::int AS n FROM fixture_scene WHERE id = ANY($1::uuid[]) OR campaign_id = ANY($2::uuid[])`,
      [[oA.sceneId, oB.sceneId], [oA.missionScope.campaignId, oB.missionScope.campaignId]]), 'readback-missing:scenes-before').n));
    const openA = await lc.openMission(oA);
    const openB = await lc.openMission(oB);
    store.live.openA = openA; store.live.openB = openB;
    const attA = oA.data.attachments[0]!.attachmentId; const attB = oB.data.attachments[0]!.attachmentId;
    const rulesA = oA.data.attachments[1]!.attachmentId; const rulesB = oB.data.attachments[1]!.attachmentId;
    const pathsOf = async (m: OpenedMission, att: UUID, prefix: string): Promise<string[]> => sorted((await lc.list(m.ctx, att, prefix)).map((e) => e.path));
    const worldA = await pathsOf(openA, attA, 'world/'); const worldB = await pathsOf(openB, attB, 'world/');
    const rulesPathsA = await pathsOf(openA, rulesA, 'rules/'); const rulesPathsB = await pathsOf(openB, rulesB, 'rules/');
    const pins = await sql(lc, 'pinned-attachments', async (q) => {
      const get = async (setId: string) => (await q(`SELECT alias, release_id FROM library_attachment WHERE set_id = $1::uuid ORDER BY alias`, [setId]))
        .map((r) => `${String(r.alias)}=${String(r.release_id)}`);
      return { a: await get(openA.view.attachments.id), b: await get(openB.view.attachments.id) };
    });
    if (pins.a.length === 0 || pins.b.length === 0) throw new JourneyStepHold('readback-missing:attachments');
    const scenesAfter = await sql(lc, 'pinned-selector', async (q) => {
      const rows = await q(`SELECT id, published_scene_id FROM fixture_campaign WHERE id = ANY($1::uuid[])`, [[oA.missionScope.campaignId, oB.missionScope.campaignId]]);
      if (rows.length !== 2) throw new JourneyStepHold('readback-missing:campaigns');
      return rows.filter((r) => r.published_scene_id !== null).length;
    });
    const w1After = await sql(lc, 'pinned-w1-members', async (q) => (await q(
      `SELECT s.path, v.revision_id, v.generation FROM library_member_slot s JOIN library_member_version v ON v.library_id = s.library_id AND v.slot_id = s.id
        WHERE s.library_id = $1 AND v.ordinal = $2 ORDER BY s.path`, [w1.libraryId, w1.ordinal])).map((x) => ({ path: String(x.path), revisionId: String(x.revision_id), generation: String(x.generation) })));
    const mk = (o: OpenedMission, r: ReservedOpening) => ({
      campaignId: r.missionScope.campaignId, sceneId: r.sceneId, storyScopeId: r.scope.scopeId, attachmentSetId: o.view.attachments.id,
      viewDigestSource: o.view.attachments.digest, operationId: r.missionScope.operationId,
    });
    set({ campaignA: mk(openA, oA), campaignB: mk(openB, oB) });
    const expectA = [`rules=${q1.releaseId}`, `world=${w1.releaseId}`]; const expectB = [`rules=${q1.releaseId}`, `world=${w2.releaseId}`];
    const checks = {
      zeroPublicSceneBeforeAdmission: scenesBefore === 0,
      campaignAPinnedW1Q1: same(pins.a, expectA),
      campaignBPinnedW2Q1: same(pins.b, expectB),
      samePathsAcrossShelves: worldA.length > 0 && same(worldA, worldB) && same(rulesPathsA, rulesPathsB) && same(rulesPathsA, [Q1_PATH]),
      campaignAWorldPathsAreW1: same(worldA, sorted(W1_PATHS)),
      oldRevisionUnaffected: same(w1After, st.w1Members),
      noPublicSceneAfterAdmission: scenesAfter === 0,
      distinctScopes: new Set([oA.scope.scopeId, oB.scope.scopeId, w1.reserved.scope.scopeId, q1.reserved.scope.scopeId]).size === 4,
    };
    return finish(['lifecycle:reserveOpening/openMission A,B', 'sql:attachments,scenes,members'], {
      'fixture_scene.before': scenesBefore, 'fixture_campaign.publishedScene': scenesAfter, 'library_attachment.A': pins.a.length, 'library_attachment.B': pins.b.length, 'member_version.w1.after': w1After.length,
    }, checks, { attachmentSetA: openA.view.attachments.id, attachmentSetADigest: openA.view.attachments.digest, attachmentSetB: openB.view.attachments.id, attachmentSetBDigest: openB.view.attachments.digest });
  };

  // A seed precondition refusal (scope pool, retained capture, ...) means no verdict can be given: HOLD, not FAIL.
  const holdOnSeedRefusal = (run: Executor): Executor => async (ctx) => {
    try { return await run(ctx); } catch (e) {
      if (e instanceof Error && e.name === 'JourneySeedError') throw new JourneyStepHold(`seed:${(e as Error & { code?: string }).code ?? e.message}`);
      throw e;
    }
  };
  return { 'w1-w2-q1-authoring': holdOnSeedRefusal(authoring), 'two-campaigns-pinned': holdOnSeedRefusal(pinned) };
}

export const IMPLEMENTED_JOURNEY_STEP_IDS: readonly JourneyStepId[] = ['w1-w2-q1-authoring', 'two-campaigns-pinned'];
