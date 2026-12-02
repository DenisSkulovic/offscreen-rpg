import assert from 'node:assert/strict';
import test from 'node:test';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { LibraryError } from '@offscreen/library/server';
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
  const db = { artifacts: [], fence: 0, inv: 0, scratchLive: true, releases: new Map(), members: new Map(), counts: new Map(), sets: new Map(), admittedW2: false };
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
      const c = r.collection; const sfx = c === 'storyA' ? 'A' : 'B';
      const facade = {
        listShelves: async () => [{ alias: 'world' }],
        find: async () => ({ entries: [{ path: 'world/README.md' }] }),
        compare: async () => {
          if (sfx === 'B' && !opt.siblingAccepted) throw new LibraryError('not-found');
          return { sameContent: false, sameRevision: false };
        },
        inspectStage: async () => ({ stageId: `stage-${sfx}`, fence: db.fence, artifacts: sfx === 'A' ? db.artifacts : (opt.bSeesA ? db.artifacts : []) }),
      };
      return {
        view: { attachments: { id: `set-${c}`, digest: dig('d') } },
        admitted: { reserved: { data: { attachments: [{ attachmentId: `att-world-${c}` }] } } },
        stage: { stageId: `stage-${sfx}` },
        ctx: { c, sceneId: `scene-${c}`, scope: { campaignId: `camp-${c}`, operationId: `op-${c}` }, view: { v: 1 }, composed: { service: { mission: () => facade } } },
      };
    },
    invoke: async (ctx, m) => {
      db.inv += 1; db.fence += 1;
      const art = { stageId: 'stage-A', artifactId: `art-${m.kind}-${db.inv}`, versionId: `ver-${db.inv}` };
      if (m.kind === 'create-scratch' || m.kind === 'create-candidate') db.artifacts.push({ artifact: art, revision: { revisionId: `rev-${db.inv}` } });
      if (m.kind === 'revise-candidate') { db.artifacts = db.artifacts.map((a) => (a.artifact.artifactId === m.artifact.artifactId ? { artifact: a.artifact, revision: { revisionId: `rev-${db.inv}` } } : a)); }
      if (m.kind === 'discard') { db.artifacts = db.artifacts.filter((a) => a.artifact.artifactId !== m.artifact.artifactId); db.scratchLive = false; }
      const artifact = m.kind === 'revise-candidate' || m.kind === 'discard' ? m.artifact : art;
      return { outcome: { kind: 'applied', artifact }, stageAfter: { artifacts: [...db.artifacts], fence: db.fence } };
    },
    authorizedRead: async () => ({ slice: { actualLength: 5 }, sliceSha256: dig('5') }),
    consult: async () => ({ record: { consultationId: 'cons-1', sliceSha256: dig('5') }, evidence: { consultationId: 'cons-1' } }),
    prepareScene: async (ctx) => ({ stageId: 'stage-A', fence: db.fence, body: { digest: dig('b') }, seal: { id: 'seal-1', digest: opt.noSeal ? '' : dig('5') }, result: { id: 'res-1', digest: dig('6') }, prepared: { id: 'prep-1', digest: dig('7') }, ctx }),
    publishPrepared: async () => { db.published = true; return { scene: { postView: 'v1' } }; },
    list: async (ctx, att, prefix) => {
      if (prefix === 'world/') { const w = ctx.c === 'storyA' ? ['world/README.md', 'world/places.md'] : [opt.pathsDiffer ? 'world/other.md' : 'world/README.md', 'world/places.md']; return w.map((path) => ({ path, handle: { h: path } })); }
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
        if (label.startsWith('o1-')) {
          const n = { 'o1-invocations': db.inv, 'o1-active-candidate': 1, 'o1-active-scratch': 0, 'o1-active-in-b': opt.bSeesA ? 1 : 0, 'o1-stage-fence': db.fence }[label];
          return { rows: [{ n }] };
        }
        if (label.startsWith('adopt-')) {
          switch (label) {
            case 'adopt-scene-before': return { rows: [{ n: opt.draftReadable ? 1 : 0 }] };
            case 'adopt-receipt-before': return { rows: [{ n: 0 }] };
            case 'adopt-selector-before': return { rows: [{ current_view: 'v0', published_scene_id: null }] };
            case 'adopt-receipt': return { rows: [{ receipt_id: 'rcpt-1', receipt_digest: dig('8'), preparation_id: 'prep-1', passage_slot_id: 'slot-1' }] };
            case 'adopt-scene': return { rows: [{ sequence: 1, post_view: 'v1', result_ref: 'res-1', prepared_ref: 'prep-1' }] };
            case 'adopt-selector-after': return { rows: [{ current_view: 'v1', published_scene_id: 'scene-storyA', active_operation_id: null }] };
            case 'adopt-fence': return { rows: [{ n: opt.wrongFence ? 77 : db.fence + 1 }] };
            case 'adopt-passage': return { rows: [{ n: 1 }] };
            default: throw new Error(`unexpected-label:${label}`);
          }
        }
        if (label.startsWith('iso-')) {
          switch (label) {
            case 'iso-a-candidate-in-b': return { rows: [{ n: opt.bSeesA ? 1 : 0 }] };
            case 'iso-b-artifacts': return { rows: [{ n: opt.bSeesA ? 1 : 0 }] };
            case 'iso-b-adoption': return { rows: [{ n: 0 }] };
            case 'iso-b-scenes': return { rows: [{ n: 0 }] };
            case 'iso-a-adoption': return { rows: [{ n: 1 }] };
            case 'iso-b-selector': return { rows: [{ current_view: 'v0', published_scene_id: null }] };
            default: throw new Error(`unexpected-label:${label}`);
          }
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

test('exactly the five assigned executors exist', () => {
  const { lc } = fakeLifecycle();
  assert.deepEqual(Object.keys(createJourneySteps(lc)), ['w1-w2-q1-authoring', 'two-campaigns-pinned', 'private-stage-mission-o1', 'seal-prepare-adopt', 'campaign-b-isolation']);
});

test('positive: W1/W2/Q1 authoring and two pinned campaigns PASS; O1/seal/isolation PASS; step 6 is HOLD no-executor', async () => {
  const { out, store } = await run();
  assert.deepEqual(out.slice(0, 6).map((s) => [s.stepId, s.status, s.reason]), [
    ['w1-w2-q1-authoring', 'PASS', 'all-discriminators-observed'],
    ['two-campaigns-pinned', 'PASS', 'all-discriminators-observed'],
    ['private-stage-mission-o1', 'PASS', 'all-discriminators-observed'],
    ['seal-prepare-adopt', 'PASS', 'all-discriminators-observed'],
    ['campaign-b-isolation', 'PASS', 'all-discriminators-observed'],
    ['next-mission-o2', 'HOLD', 'no-executor'],
  ]);
  assert.equal(store.state.o1.siblingRefusalCode, 'not-found');
  assert.equal(store.state.adopt.receiptId, 'rcpt-1');
  assert.equal(store.state.adopt.sealDigest, dig('5'));
  assert.equal(out[2].sqlCounts['fixture_invocation.o1'], 4);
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

const failing = async (opt, idx, key) => {
  const { out } = await run(opt);
  assert.equal(out[idx].status, 'FAIL', `${out[idx].stepId}:${out[idx].reason}`);
  assert.equal(out[idx].negativeResults[key], false);
  return out;
};
test('negative: sibling candidate accepted => FAIL', async () => { await failing({ siblingAccepted: true }, 2, 'siblingCandidateRefused'); });
test('negative: draft readable before adoption => FAIL', async () => { await failing({ draftReadable: true }, 3, 'draftNotPublishedBeforeAdoption'); });
test('negative: wrong adoption fence => FAIL', async () => { await failing({ wrongFence: true }, 3, 'adoptionFenceEqualsPrepared'); });
test('negative: B sees A candidate => FAIL at O1 sibling-not-in-B (later step SKIPPED)', async () => {
  const out = await failing({ bSeesA: true }, 2, 'siblingCandidateNotInB');
  assert.equal(out[3].status, 'SKIPPED');
});
test('negative: missing seal digest => HOLD', async () => {
  const { out } = await run({ noSeal: true });
  assert.equal(out[3].status, 'HOLD'); assert.match(out[3].reason, /readback-missing:seal-digest/);
  assert.equal(out[4].status, 'SKIPPED');
});
test('negative: step order violation => HOLD prior-step-state-missing / SKIPPED', async () => {
  const { lc } = fakeLifecycle();
  const steps = createJourneySteps(lc, createJourneyStore());
  for (const id of ['private-stage-mission-o1', 'seal-prepare-adopt', 'campaign-b-isolation']) {
    await assert.rejects(() => steps[id]({ host: hostOf(), sourceSha: SHA }), (e) => e.name === 'JourneyStepHold' && e.code === 'prior-step-state-missing');
  }
  const out = await runJourneySegment(hostOf(), SHA, ports({ 'seal-prepare-adopt': steps['seal-prepare-adopt'] }), 'pre-restart');
  assert.equal(out[0].reason, 'no-executor'); assert.equal(out[3].status, 'SKIPPED');
});
