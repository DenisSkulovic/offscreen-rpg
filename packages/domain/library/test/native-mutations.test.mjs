import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import * as T from '../test-dist/fixtures/native-target.js';
import * as D from '../test-dist/fixtures/composition.js';
import { chmodSync, mkdtempSync, realpathSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { LibraryError } from '@offscreen/library/server';
import {
  NATIVE_MUTATION_CASES, NATIVE_MUTATION_ORDINALS, evaluateNativeMutationCase, runNativeMutationCase,
} from '../test-dist/fixtures/native-mutations.js';

describe('native-mutations registry (offline, no connection)', () => {
  it('pins the derived zero-based ordinals', () => {
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.scratch, { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, settle: 4 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.reviseMember, { reserve: 0, readPending: 1, readNamespace: 2, permit: 3, parentRead: 4, settle: 5 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.compare, { capture: 0, finalRead: 1 });
    assert.deepEqual(NATIVE_MUTATION_ORDINALS.seal, { bodyCheck: 0, verify: 1, commit: 2 });
  });
  it('unique ids/budgets, bounded, >=3 discriminators with an origin count', () => {
    const ids = NATIVE_MUTATION_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(NATIVE_MUTATION_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of NATIVE_MUTATION_CASES) {
      assert.ok(c.discriminators.length >= 3, c.id);
      assert.ok(c.discriminators.some((d) => /origin/i.test(d.id)), c.id);
      assert.ok(c.budget.barrierDeadlineMs <= 15_000 && c.budget.caseDeadlineMs <= 25_000);
      for (const r of c.routes) {
        assert.ok(['library.mutation', 'library.read', 'library.seal'].includes(r.policyName));
        if (r.action === 'suppress-ack') assert.equal(r.edge, 'after-commit');
      }
    }
    const route = (id) => NATIVE_MUTATION_CASES.find((c) => c.id === id).routes[0];
    assert.equal(route('a4-lost-permit-ack').ordinal, 3);
    assert.equal(route('a4-create-scratch-after-io-discard').ordinal, 4);
    assert.equal(route('a4-revise-member-after-io-terminal').ordinal, 5);
    assert.equal(route('a4-compare-private-left-discard').requiresBodyTerminal, true);
    assert.equal(route('a4-seal-after-io-discard').ordinal, 2);
  });
  it('missing => HOLD, mismatch => FAIL, never PASS', () => {
    const def = NATIVE_MUTATION_CASES.find((c) => c.id === 'a4-exact-stage-replay');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeMutationCase(def, all).status, 'PASS');
    const { originDeltaOnReplay, ...missing } = all; void originDeltaOnReplay;
    assert.equal(evaluateNativeMutationCase(def, missing).status, 'HOLD');
    assert.equal(evaluateNativeMutationCase(def, { ...all, originDeltaOnReplay: 1 }).status, 'FAIL');
    assert.equal(evaluateNativeMutationCase(def, undefined).status, 'HOLD');
    assert.equal(evaluateNativeMutationCase(def, all, new Error('x')).status, 'FAIL');
  });
  it('unauthorized host is rejected without connecting', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(runNativeMutationCase(NATIVE_MUTATION_CASES[0], { target: {}, ...throwing }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
  });
});

import { mutationStatus, readStageData, stageDelta, stageKindOf, createMutationSeedPort } from '../test-dist/fixtures/native-mutations.js';

describe('R12-06 part a: scoped status/data readers (recording stubs, NOT native proof)', () => {
  const STAGE = '00000000-0000-4000-8000-000000000a01';
  const INV = '00000000-0000-4000-8000-000000000a02';
  it('mutationStatus filters the exact stage + invocation (no global LIMIT 2)', async () => {
    const calls = [];
    const sql = (rows) => ({ query: async (text, values) => { calls.push([text, values]); return { rows }; }, close: async () => {} });
    assert.equal(await mutationStatus(sql([]), { stageId: STAGE, invocationId: INV }), 'absent');
    assert.equal(await mutationStatus(sql([{ status: 'settled' }]), { stageId: STAGE, invocationId: INV }), 'settled');
    assert.equal(await mutationStatus(sql([{ status: 'a' }, { status: 'b' }]), { stageId: STAGE, invocationId: INV }), 'ambiguous');
    for (const [text, values] of calls) {
      assert.match(text, /stage_id = \$1::uuid AND invocation_id = \$2::uuid/);
      assert.doesNotMatch(text, /LIMIT/);
      assert.deepEqual(values, [STAGE, INV]);
    }
  });
  it('readStageData reads per-stage rows; stageDelta is a delta (seed effects excluded)', async () => {
    const mk = (fence, pending, charges, active) => ({ query: async (text) => ({ rows:
      /FROM library_stage/.test(text) ? [{ fence, state: 'open', pending_invocation_id: pending }]
        : /FROM library_mutation/.test(text) ? []
          : /FROM library_active_artifact/.test(text) ? active
            : charges.map((id) => ({ id })) }), close: async () => {} });
    const art = { artifact_id: 'A', version_id: 'V1', kind: 'scratch', revision_id: 'ab'.repeat(32), document_id: 'D', generation: '1' };
    const before = await readStageData(mk(0, null, ['c1'], [art]), STAGE, INV);
    const after = await readStageData(mk(1, INV, ['c1', 'c2'], [art, { ...art, artifact_id: 'B' }]), STAGE, INV);
    assert.equal(before.mutation, 'absent');
    assert.deepEqual(stageDelta(before, after), { fenceDelta: 1, newCharges: 1, newActiveVersions: 1, pendingChanged: true });
    await assert.rejects(readStageData({ query: async () => ({ rows: [] }), close: async () => {} }, STAGE, INV), { code: 'stage-row-count' });
  });
  it('part b: compare/read/seal cases map to their own stage kinds; every other case maps to one stage kind', () => {
    assert.equal(stageKindOf('a4-compare-private-left-discard'), 'compare');
    assert.equal(stageKindOf('a4-read-race-discard'), 'readRace');
    assert.equal(stageKindOf('a4-seal-after-io-discard'), 'seal');
    assert.equal(stageKindOf('a4-revise-member-after-io-terminal'), 'reviseMember');
    assert.equal(stageKindOf('a4-create-candidate-passage-evidence'), 'createCandidateWithEvidence');
    assert.equal(stageKindOf('a4-lost-permit-ack'), 'createScratch');
  });
  it('a forged target is refused before the seed port or any session is touched', async () => {
    const boom = new Proxy({}, { get() { throw new Error('touched'); } });
    await assert.rejects(runNativeMutationCase(NATIVE_MUTATION_CASES[0], { target: {}, mutationSeed: boom, openSession: boom, compose: boom, originCounts: boom }),
      (e) => e.code === 'not-authorized' || /authorizeTarget/.test(String(e.message)));
    assert.equal(typeof createMutationSeedPort, 'function');
  });
});


// ---------------------------------------------------------------- R12-06 part b: recording-adapter EXECUTION (NOT native proof)
// ---- recording-adapter proof (NOT native): hosts below are stubs; no storage/DB/origin is exercised.
const UU = (n) => `00000000-0000-4000-8000-00000000000${n}`;
const NONCE = '0123456789abcdef';
function authorizedTarget() {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-native-hist-')));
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
const A0 = { stageId: 'stg', artifactId: 'A', versionId: 'vA' };
const S0 = { stageId: 'stg', artifactId: 'S', versionId: 'vS' };
function recWorld(k = {}) {
  const st = { origin: 0, pending: null, fence: 0, state: 'open', terminated: false, mutRows: 0, mutStatus: null, sealRows: 0,
    active: [{ ...A0 }, { ...S0 }] };
  const act = (a) => st.active.some((x) => x.artifactId === a.artifactId && x.versionId === a.versionId);
  const sql = { close: async () => {}, query: async (text, v) => {
    if (/FROM library_stage WHERE id/.test(text)) return { rows: [{ fence: st.fence, state: st.state, pending_invocation_id: st.pending }] };
    if (/FROM library_mutation WHERE stage_id/.test(text)) return { rows: st.mutStatus === null || v[1] !== 'inv1' ? [] : [{ status: st.mutStatus, attempt_count: 1, expected_fence: 0, settled_fence: null }] };
    if (/FROM library_active_artifact a JOIN/.test(text)) return { rows: st.active.map((x) => ({ artifact_id: x.artifactId, version_id: x.versionId, kind: 'candidate', revision_id: 'r', document_id: 'd', generation: 1 })) };
    if (/SELECT id FROM library_budget_charge/.test(text)) return { rows: [] };
    const m = /FROM (\w+)/.exec(text);
    const n = m?.[1] === 'library_mutation' ? st.mutRows : m?.[1] === 'library_seal' ? st.sealRows : m?.[1] === 'library_active_artifact' ? st.active.length : 0;
    return { rows: [{ n }] };
  } };
  const compose = ({ barrier }) => {
    const database = D.wrapDatabase({ db: {}, withClient: () => {}, checkConnection: () => {}, telemetrySnapshot: () => {}, close: async () => {}, transaction: async (_p, run) => run({}) }, barrier);
    const tx = (name) => database.transaction({ name }, async () => {});
    const finalSnapshot = async (a) => { await tx('library.read'); if (k.readIgnores) return; if (st.state !== 'open') throw new LibraryError('not-eligible'); if (!act(a)) throw new LibraryError('not-found'); };
    const service = {
      mission: () => ({
        mutate: async (req) => {
          if (req.competing) {
            await tx('library.mutation');
            if (st.pending !== null && !k.competingSucceeds) throw new LibraryError('busy');
            return { disposition: 'applied' };
          }
          await tx('library.mutation'); st.pending = 'inv1'; st.mutStatus = 'pending'; st.mutRows = 1;
          for (let i = 0; i < 3; i += 1) await tx('library.mutation');
          st.origin += 1;
          await tx('library.mutation');
          if (st.terminated && !k.settleAfterTerminate) throw new LibraryError('not-eligible');
          st.active.push({ stageId: 'stg', artifactId: 'B', versionId: 'vB' });
          if (k.settleDisturbsA) st.active[0].versionId = 'vA9';
          st.mutStatus = 'applied'; st.pending = null; st.fence += 1; if (k.settleTwice) st.mutRows += 1;
          return { disposition: 'applied' };
        },
        readArtifact: async (i) => { await tx('library.read'); st.origin += 1; await finalSnapshot(i.artifact); return { slice: 'x' }; },
        compare: async (i) => {
          await tx('library.read');
          const crossed = i.left.artifact?.artifactId === 'S' || i.right.artifact?.artifactId === 'S';
          if (crossed && !k.crossedOrigin) throw new LibraryError('invalid-input');
          st.origin += 1;
          await finalSnapshot((i.left.artifact ?? i.right.artifact));
          return { sameContent: true };
        },
      }),
      publication: { seal: async () => {
        await tx('library.read'); await tx('library.seal');
        if (st.pending !== null) throw new LibraryError('busy');
        st.origin += 1;
        await tx('library.seal');
        if (st.terminated) throw new LibraryError('not-eligible');
        if (!act(A0) && !k.sealIgnores) throw new LibraryError('not-found');
        st.sealRows += 1; st.state = 'sealed'; return { id: 'seal' };
      } },
    };
    return { database, service, observations: { origin: [], originUnderTransaction: [], observerErrors: [] } };
  };
  const control = {
    discardPrivate: async () => { st.active = st.active.filter((x) => x.artifactId !== 'A'); },
    competingRevise: async () => { st.active[0].versionId = 'vA2'; },
    seal: async () => { st.sealRows += 1; st.state = 'sealed'; },
    terminate: async () => { st.terminated = true; },
  };
  const stage = {
    kind: 'createScratch', caseId: 'x', scope: { s: 1 }, view: { v: 1 }, stageId: 'stg', invocationId: 'inv1',
    requests: { createScratch: { orig: true } }, seededArtifact: A0, unrelated: S0, evidence: null, dataAtSeed: {},
    compareInput: { left: { kind: 'artifact', artifact: A0 }, right: { kind: 'member', handle: 'h' } },
    crossedCompareInput: { left: { kind: 'member', handle: 'h' }, right: { kind: 'artifact', artifact: S0 } },
    sealBody: { id: 'b' }, competing: { kind: 'discard', request: { competing: true }, body: null }, control,
  };
  const host = {
    target: authorizedTarget(), openSession: async () => sql, compose,
    originCounts: async () => ({ s1: { get: st.origin, head: 0, put: 0, other: 0 } }),
    mutationSeed: { seedMutationStage: async (id) => ({ ...stage, caseId: id, competing: id.endsWith('seal') ? { kind: 'seal', request: null, body: { id: 'b' } } : stage.competing }) },
  };
  return { host, st };
}
const mdef = (id) => NATIVE_MUTATION_CASES.find((c) => c.id === id);
const runR = async (id, k) => runNativeMutationCase(mdef(id), recWorld(k).host);

describe('R12-06 part b executors against a recording host (recording-adapter proof, NOT native)', () => {
  for (const id of ['a4-create-scratch-after-io-discard', 'a4-create-scratch-after-io-revise', 'a4-create-scratch-after-io-seal']) {
    it(`${id}: competing action refuses (busy) while pending; original settles once -> PASS`, async () => {
      const r = await runR(id, {});
      assert.equal(r.status, 'PASS', JSON.stringify(r));
      assert.equal(r.observed.competingRefusalCode, 'busy');
    });
  }
  it('exclusion deviations FAIL: competing succeeds while pending; original settles twice; other active changed', async () => {
    assert.equal((await runR('a4-create-scratch-after-io-discard', { competingSucceeds: true })).reason, 'mismatch:competingRefusalCode');
    assert.equal((await runR('a4-create-scratch-after-io-discard', { settleTwice: true })).reason, 'mismatch:mutationRowDelta');
    assert.equal((await runR('a4-create-scratch-after-io-discard', { settleDisturbsA: true })).status, 'FAIL');
  });
  it('terminal while pending: settlement refuses, no revival, custody retained -> PASS; settlement success -> FAIL', async () => {
    const ok = await runR('a4-create-scratch-after-io-terminal', {});
    assert.equal(ok.status, 'PASS', JSON.stringify(ok));
    assert.equal(ok.observed.retainedStatus, 'pending');
    assert.equal((await runR('a4-create-scratch-after-io-terminal', { settleAfterTerminate: true })).status, 'FAIL');
  });
  it('A2 read race: selected identity change fails the final snapshot; unrelated pointer succeeds; read succeeding after change FAILS', async () => {
    for (const id of ['a4-read-race-discard', 'a4-read-race-supersede', 'a4-read-race-seal', 'a4-read-unrelated-after-discard']) {
      const r = await runR(id, {});
      assert.equal(r.status, 'PASS', `${id} ${JSON.stringify(r)}`);
    }
    assert.equal((await runR('a4-read-race-discard', { readIgnores: true })).status, 'FAIL');
    assert.equal((await runR('a4-read-unrelated-after-discard', { readIgnores: true })).status, 'PASS', 'unrelated read is unaffected by the knob');
  });
  it('compare private operand: refuses after discard/supersede; equality after discard FAILS; crossed document refuses before origin', async () => {
    for (const id of ['a4-compare-private-left-discard', 'a4-compare-private-right-supersede', 'a4-compare-crossed-document-refused']) {
      const r = await runR(id, {});
      assert.equal(r.status, 'PASS', `${id} ${JSON.stringify(r)}`);
    }
    assert.equal((await runR('a4-compare-private-left-discard', { readIgnores: true })).status, 'FAIL');
    assert.equal((await runR('a4-compare-crossed-document-refused', { crossedOrigin: true })).status, 'FAIL');
  });
  it('seal race: competing transition before commit refuses; seal returning FAILS; sealed then mutation refuses', async () => {
    assert.equal((await runR('a4-seal-after-io-discard', {})).status, 'PASS');
    assert.equal((await runR('a4-seal-after-io-revise', {})).status, 'PASS');
    assert.equal((await runR('a4-seal-after-io-terminal', {})).status, 'PASS');
    assert.equal((await runR('a4-seal-after-io-discard', { sealIgnores: true })).status, 'FAIL');
  });
  it('a missing native observation is HOLD, never PASS', () => {
    const def = mdef('a4-create-scratch-after-io-discard');
    const all = Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
    assert.equal(evaluateNativeMutationCase(def, all).status, 'PASS');
    const { competingRefusalCode, ...rest } = all; void competingRefusalCode;
    assert.equal(evaluateNativeMutationCase(def, rest).status, 'HOLD');
  });
});
