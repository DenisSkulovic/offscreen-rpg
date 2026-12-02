import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as T from '../test-dist/fixtures/native-target.js';
import { runJourneySegment } from '../test-dist/fixtures/native-journey.js';
import { createJourneySteps, createJourneyStore } from '../test-dist/fixtures/native-journey-steps.js';

const NONCE = '0123456789abcdef';
const UU = (n) => `00000000-0000-4000-8000-00000000000${n}`;
function authorizedTarget() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-native-obs-')));
  const credsPath = path.join(dir, 'creds.json');
  writeFileSync(credsPath, JSON.stringify({ postgresPassword: 'pw', storage: [{ scopeId: UU(1), accessKeyId: 'ak', secretAccessKey: 'sk' }] }), { mode: 0o600 });
  chmodSync(credsPath, 0o600);
  const body = {
    format: T.NATIVE_MANIFEST_FORMAT, sourceSha: 'a'.repeat(40), nonce: NONCE, authorizationId: 'auth-1', repoRoot: dir,
    postgres: { containerId: 'c'.repeat(64), imageId: `sha256:${'d'.repeat(64)}`, host: '127.0.0.1', port: 55432, dbName: `offscreen_lib_${NONCE}`, role: `offscreen_lib_${NONCE}`, systemIdentifier: '7000000000000000001', databaseOid: '16384', dataDir: '/var/lib/postgresql/data/pgdata', mountSource: '/mnt/pg', mountDestination: '/var/lib/postgresql/data' },
    storage: { context: 'kind-test', clusterUid: UU(3), namespace: `offscreen-lib-${NONCE}`, namespaceUid: UU(4), deploymentName: 'seaweed', deploymentUid: UU(5), containerName: 'seaweed', imageId: `registry.local/seaweed@sha256:${'e'.repeat(64)}`, serviceName: 'seaweed', serviceUid: UU(6), podUid: UU(7), replicaSetUid: UU(8), servicePort: 8333, localPort: 19000, retainedVolumes: [{ pvcName: 'data', pvcUid: UU(9), pvName: 'pv-data', pvUid: UU(1) }], deploymentId: UU(2), scopes: [{ scopeId: UU(1), bucket: `lib-${NONCE}-00`, region: 'us-east-1', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'c'.repeat(64) }] },
    credentialsFile: credsPath,
    resource: { postgresMemoryBytes: 2 * 1024 ** 3, postgresDiskBytes: 8 * 1024 ** 3, storageMemoryBytes: 768 * 1024 ** 2, storageDiskBytes: 2 * 1024 ** 3 },
    permissions: { preflight: true, migrate: true, run: true, restart: true },
  };
  return T.authorizeTarget({ ...body, manifestDigest: T.computeManifestDigest(body) }, 'run', { hasJournal: false });
}


const SHA = 'a'.repeat(40);
const dig = (c) => c.repeat(64);

/** In-memory lifecycle: models the SQL the executors read back; `opt` injects the discriminating faults. */
function fakeLifecycle(opt = {}) {
  const db = { releases: new Map(), members: new Map(), counts: new Map(), sets: new Map(), admittedW2: false };
  const log = [];
  const lc = {
    nonce: '0123456789abcdef',
    preflightCollections: async (p) => { log.push(['preflight', p.length]); },
    reserveReference: async (caseId, o = {}) => ({ caseId, o, kind: o.purpose === 'rules' ? 'Q1' : o.successor ? 'W2' : 'W1' }),
    admitReference: async (r) => {
      const k = r.kind; const lib = k === 'Q1' ? 'lib-rules' : 'lib-world';
      const ordinal = k === 'W2' ? 1 : 0;
      const rev = (p, n) => `${dig(String(n))}`;
      const members = k === 'Q1' ? [{ path: 'rules/RULES.md', revisionId: dig('7'), generation: '1' }]
        : k === 'W1' ? [{ path: 'world/README.md', revisionId: dig('1'), generation: '1' }, { path: 'world/places.md', revisionId: dig('2'), generation: '1' }]
          : [{ path: 'world/README.md', revisionId: dig('3'), generation: '2' }];
      void rev;
      const digest = dig(k === 'W1' ? 'a' : k === 'W2' ? 'b' : 'c');
      const a = {
        releaseId: `rel-${k}`, rootId: `root-${k}`, digest, libraryId: lib, ordinal, memberCount: k === 'Q1' ? 1 : 2,
        members: members.map((m) => ({ ...m, scopeId: 's' })),
        delta: { revised: k === 'W2' ? [members[0]] : [], added: [] },
        reserved: { data: { purpose: k === 'Q1' ? 'rules' : 'world', parent: k === 'W2' ? { rootId: 'root-W1' } : null }, scope: { scopeId: k === 'Q1' ? 'scope-rules' : 'scope-world' } },
      };
      db.releases.set(a.releaseId, a); db.counts.set(lib, (db.counts.get(lib) ?? 0) + 1);
      db.members.set(`${lib}:${ordinal}`, members);
      if (k === 'W2') db.admittedW2 = true;
      return a;
    },
    reserveOpening: async (world, o) => {
      const c = o.collection;
      return { sceneId: `scene-${c}`, missionScope: { campaignId: `camp-${c}`, operationId: `op-${c}` }, scope: { scopeId: `scope-${c}` },
        data: { attachments: [{ attachmentId: `att-world-${c}` }, { attachmentId: `att-rules-${c}` }] }, world, rules: o.rules, collection: c };
    },
    openMission: async (r) => {
      db.sets.set(`set-${r.collection}`, [`rules=${opt.pinWrong ? 'rel-OTHER' : r.rules.releaseId}`, `world=${r.world.releaseId}`]);
      return { view: { attachments: { id: `set-${r.collection}`, digest: dig('d') } }, ctx: { c: r.collection } };
    },
    list: async (ctx, att, prefix) => {
      if (prefix === 'rules/') return [{ path: 'rules/RULES.md' }];
      return ctx.c === 'storyA' ? [{ path: 'world/README.md' }, { path: 'world/places.md' }] : [{ path: opt.pathsDiffer ? 'world/other.md' : 'world/README.md' }, { path: 'world/places.md' }];
    },
    withSession: async (label, run) => run({
      query: async (t, v = []) => {
        log.push(['sql', label]);
        if (t.includes('FROM library_release r JOIN library_root')) {
          if (opt.missingReadback) return { rows: [] };
          const r = db.releases.get(v[0]);
          return { rows: r ? [{ digest: opt.wrongDigest && r.releaseId === 'rel-W2' ? dig('f') : r.digest, member_count: r.memberCount }] : [] };
        }
        if (t.includes('count(*)::int AS n FROM library_release')) return { rows: [{ n: db.counts.get(v[0]) ?? 0 }] };
        if (t.includes('FROM library_member_slot')) {
          const ms = db.members.get(`${v[0]}:${v[1]}`) ?? [];
          const changed = opt.oldRevisionChanged && db.admittedW2 && v[0] === 'lib-world' && v[1] === 0;
          return { rows: ms.map((m) => ({ path: m.path, revision_id: changed ? dig('9') : m.revisionId, generation: m.generation })) };
        }
        if (t.includes('FROM fixture_scene')) return { rows: [{ n: opt.sceneBeforeAdmission ? 1 : 0 }] };
        if (t.includes('FROM library_attachment')) return { rows: (db.sets.get(v[0]) ?? []).map((x) => ({ alias: x.split('=')[0], release_id: x.split('=')[1] })) };
        if (t.includes('FROM fixture_campaign')) return { rows: [{ id: 'a', published_scene_id: null }, { id: 'b', published_scene_id: null }] };
        throw new Error(`unexpected-sql:${t.slice(0, 40)}`);
      },
    }),
  };
  return { lc, log, db };
}

const hostOf = () => ({ target: authorizedTarget(), originCounts: async () => ({}) });
const ports = (steps) => ({ steps, restart: async () => { throw new Error('no'); }, now: () => 1 });
const run = async (opt) => {
  const { lc, log } = fakeLifecycle(opt);
  const store = createJourneyStore();
  const steps = createJourneySteps(lc, store);
  const out = await runJourneySegment(hostOf(), SHA, ports(steps), 'pre-restart');
  return { out, store, log, steps };
};

test('only the two assigned executors exist', () => {
  const { lc } = fakeLifecycle();
  assert.deepEqual(Object.keys(createJourneySteps(lc)), ['w1-w2-q1-authoring', 'two-campaigns-pinned']);
});

test('positive: W1/W2/Q1 authoring and two pinned campaigns PASS; step 3 is HOLD no-executor', async () => {
  const { out, store } = await run();
  assert.deepEqual(out.slice(0, 3).map((s) => [s.stepId, s.status, s.reason]), [
    ['w1-w2-q1-authoring', 'PASS', 'all-discriminators-observed'],
    ['two-campaigns-pinned', 'PASS', 'all-discriminators-observed'],
    ['private-stage-mission-o1', 'HOLD', 'no-executor'],
  ]);
  const [a, b] = out;
  assert.ok(Object.values(a.negativeResults).length >= 9 && Object.values(a.negativeResults).every((v) => v === true));
  assert.equal(a.sqlCounts['library_release.world'], 2);
  assert.equal(a.sqlCounts['library_release.rules'], 1);
  assert.equal(b.sqlCounts['fixture_scene.before'], 0);
  assert.equal(b.negativeResults.zeroPublicSceneBeforeAdmission, true);
  assert.equal(a.resourceObservations.w2Digest, dig('b'));
  // Retained state is plain JSON identities (derivable from SQL), not closures.
  assert.deepEqual(JSON.parse(JSON.stringify(store.state)), store.state);
  assert.equal(store.state.w2.releaseId, 'rel-W2');
  assert.equal(store.state.campaignA.campaignId, 'camp-storyA');
});

test('negative: missing readback => HOLD; later steps SKIPPED', async () => {
  const { out } = await run({ missingReadback: true });
  assert.equal(out[0].status, 'HOLD');
  assert.match(out[0].reason, /^hold:readback-missing:/);
  assert.equal(out[1].status, 'SKIPPED');
});

test('negative: wrong digest readback => FAIL naming the discriminator', async () => {
  const { out } = await run({ wrongDigest: true });
  assert.equal(out[0].status, 'FAIL');
  assert.equal(out[0].negativeResults.w2DigestReadbackEqual, false);
  assert.equal(out[1].status, 'SKIPPED');
});

test('negative: old revision changed after W2 => FAIL', async () => {
  const { out } = await run({ oldRevisionChanged: true });
  assert.equal(out[0].status, 'FAIL');
  assert.equal(out[0].negativeResults.w1RevisionsUnchangedAfterW2, false);
});

test('negative: public scene before admission => FAIL', async () => {
  const { out } = await run({ sceneBeforeAdmission: true });
  assert.equal(out[0].status, 'PASS');
  assert.equal(out[1].status, 'FAIL');
  assert.equal(out[1].negativeResults.zeroPublicSceneBeforeAdmission, false);
});

test('negative: wrong pin or differing shelf paths => FAIL', async () => {
  assert.equal((await run({ pinWrong: true })).out[1].negativeResults.campaignAPinnedW1Q1, false);
  const d = await run({ pathsDiffer: true });
  assert.equal(d.out[1].status, 'FAIL');
  assert.equal(d.out[1].negativeResults.samePathsAcrossShelves, false);
});

test('negative: missing prior step state => HOLD; missing executor => HOLD no-executor', async () => {
  const { lc } = fakeLifecycle();
  const steps = createJourneySteps(lc, createJourneyStore());
  const only2 = await runJourneySegment(hostOf(), SHA, ports({ 'two-campaigns-pinned': steps['two-campaigns-pinned'] }), 'pre-restart');
  assert.equal(only2[0].status, 'HOLD'); assert.equal(only2[0].reason, 'no-executor');
  const bare = await runJourneySegment(hostOf(), SHA, ports({ 'two-campaigns-pinned': steps['two-campaigns-pinned'] }), 'pre-restart');
  assert.equal(bare[1].status, 'SKIPPED');
  const ordered = await runJourneySegment(hostOf(), SHA, ports({ 'w1-w2-q1-authoring': async () => ({ commands: [], sqlCounts: {}, negativeResults: {}, resourceObservations: {}, passed: false }), 'two-campaigns-pinned': steps['two-campaigns-pinned'] }), 'pre-restart');
  assert.equal(ordered[0].status, 'FAIL'); assert.equal(ordered[1].status, 'SKIPPED');
});
