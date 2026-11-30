import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BINDINGS, QualificationError, buildInvocation, cleanup, detectorSelfCheck, fixtureRunArgv, hashTreeEntries, names,
  networkCreateArgv, newRunId, ownedLabels, parseArgs, parseFixtureCounts, parseProbeOutput, qualify, scanForCanaries, webRunArgv,
} from './web-e1-artifact-qualification.mjs';
import { createFixture, parseFixtureArgs } from './web-e1-artifact-fixture.mjs';

process.env.APP_RELEASE_SKIP_DOCKER = '1';
const RUN = 'e1q-testrun-00000001';
const IMG = `sha256:${'a'.repeat(64)}`;
const CANARIES = { betterAuth: 'BA-BUILD-x1x1x1', github: 'GH-BUILD-x2x2x2', runtimeBetterAuth: 'BA-RUN-x3x3x3', runtimeGithub: 'GH-RUN-x4x4x4' };

test('refuses without exact confirmation', async () => {
  for (const a of [[], ['--confirm-disposable'], ['--confirm-disposable', 'yes'], ['--x', 'next-e1-artifact']]) {
    assert.throws(() => parseArgs(a), (e) => e.code === 'confirmation-required');
  }
  assert.deepEqual(parseArgs(['--confirm-disposable', 'next-e1-artifact']), { confirmed: true });
  const trace = [];
  await assert.rejects(qualify({ run: (...a) => { trace.push(a); return { status: 0, stdout: '' }; }, runId: RUN }, { confirmed: false }));
  assert.equal(trace.length, 0);
});

test('argv: owned labels, internal network, fixed aliases, no pull, no publish', () => {
  assert.deepEqual(ownedLabels(RUN), { 'offscreen.qualification': 'next-e1-artifact', 'offscreen.qualification.run': RUN });
  assert.throws(() => ownedLabels('bad id'));
  assert.ok(networkCreateArgv(RUN).includes('--internal'));
  for (const b of ['a', 'b']) {
    const f = fixtureRunArgv({ runId: RUN, imageId: IMG, network: names(RUN).network, binding: b, fixtureFile: '/x/f.mjs' });
    assert.equal(f[f.indexOf('--network-alias') + 1], BINDINGS[b].alias);
    assert.ok(f.includes('--pull') && f[f.indexOf('--pull') + 1] === 'never' && !f.includes('-p') && !f.includes('--publish'));
    assert.ok(f.includes(IMG));
  }
  const w = webRunArgv({ runId: RUN, imageId: IMG, network: 'n', namespace: 'next-e1-a', canaries: CANARIES });
  assert.ok(w.includes('OFFSCREEN_WEB_PROFILE=release-edge') && w.includes('OFFSCREEN_WEB_API_NAMESPACE=next-e1-a') && !w.includes('-p'));
  assert.throws(() => webRunArgv({ runId: RUN, imageId: 'latest', network: 'n', namespace: 'x', canaries: CANARIES }));
  const b = buildInvocation(RUN, CANARIES);
  assert.ok(b.args.includes('API_PROXY_ORIGIN') && !b.args.includes('--build-arg') && b.args.includes(`OFFSCREEN_LAB_WEB_IMAGE=${names(RUN).image}`));
});

test('canary detector: positive control, no false scan', () => {
  detectorSelfCheck(Object.values(CANARIES));
  const hits = scanForCanaries([{ name: 'a', data: Buffer.from('xx BA-RUN-x3x3x3 yy') }, { name: 'b', data: Buffer.from('clean chunk') }], Object.values(CANARIES));
  assert.deepEqual(hits, ['a']);
  assert.deepEqual(scanForCanaries([{ name: 'c', data: Buffer.from('BA-RUN-x3') }], Object.values(CANARIES)), []);
  assert.throws(() => scanForCanaries([], ['short']));
});

test('tree hash is order independent, content sensitive, rejects escapes', () => {
  const e = [{ path: 'b', data: Buffer.from('2') }, { path: 'a', data: Buffer.from('1') }];
  assert.equal(hashTreeEntries(e), hashTreeEntries([...e].reverse()));
  assert.notEqual(hashTreeEntries(e), hashTreeEntries([{ path: 'a', data: Buffer.from('1') }, { path: 'b', data: Buffer.from('3') }]));
  assert.throws(() => hashTreeEntries([{ path: '../x', data: Buffer.from('') }]));
  assert.throws(() => hashTreeEntries([{ path: 'l', linkTarget: '/etc/passwd' }]));
});

test('parsers reject malformed output', () => {
  assert.throws(() => parseProbeOutput('nope'));
  assert.throws(() => parseProbeOutput('{"bad":{"status":1,"body":""}}'));
  assert.throws(() => parseFixtureCounts('{"me":1}'));
  assert.equal(parseFixtureCounts('{"me":0,"stories":0,"drafts":0,"unexpected":0,"refused":0}').me, 0);
  assert.match(newRunId('abcdef0123', 1), /^e1q-/);
});

/** Injected runner simulating docker; web probes return per-binding marker pages. */
function harness({ invalidServed = false, dirty = false, foreignLabel = false, imageDrift = false } = {}) {
  const trace = []; let lastMode = 'normal'; let n = 0; let inspectN = 0; const kinds = new Map();
  const zero = '{"me":0,"stories":0,"drafts":0,"unexpected":0,"refused":0}';
  const run = (cmd, args) => {
    trace.push([cmd, ...args]);
    if (cmd === 'git') return { status: 0, stdout: args[0] === 'status' ? (dirty ? ' M x' : '') : 'deadbeef\n' };
    if (cmd === 'env') return { status: 0, stdout: '' };
    const sub = args[0];
    if (sub === 'image') {
      inspectN += 1;
      return { status: 0, stdout: JSON.stringify([{ Id: imageDrift && inspectN > 1 ? `sha256:${'b'.repeat(64)}` : IMG, RootFS: { Layers: ['l1', 'l2'] } }]) };
    }
    if (sub === 'create' || sub === 'run') {
      n += 1; const id = `c${String(n).padStart(2, '0')}`.padEnd(12, 'f').replace(/[^0-9a-f]/g, 'e');
      kinds.set(id, args); const m = args.find((a) => typeof a === 'string' && a.startsWith('--mode=')); if (m) lastMode = m.slice(7); return { status: 0, stdout: `${id}\n` };
    }
    if (sub === 'network' && args[1] === 'inspect') return { status: 0, stdout: foreignLabel ? 'other-run\n' : `${RUN}\n` };
    if (sub === 'cp' || sub === 'network' || sub === 'rm') return { status: 0, stdout: '' };
    if (sub === 'inspect' || (cmd === 'docker' && args[1] === 'inspect')) return { status: 0, stdout: foreignLabel ? 'other-run\n' : `${RUN}\n` };
    if (sub === 'exec') {
      const script = args.join(' ');
      if (script.includes('__counts')) return { status: 0, stdout: zero };
      const web = kinds.get(args[1]) ?? [];
      const ns = web.find((a) => a.startsWith('OFFSCREEN_WEB_API_NAMESPACE='))?.split('=')[1];
      const bad = web.includes('OFFSCREEN_WEB_PROFILE=local-compat') || ns === undefined || ns === 'next-e1-zzz' || ns === 'Not_A_Namespace!';
      const mine = ns === 'next-e1-a' ? BINDINGS.a : BINDINGS.b;
      const other = ns === 'next-e1-a' ? BINDINGS.b : BINDINGS.a;
      const r = {};
      for (const w of ['anon', 'wrong', 'right']) {
        r[`/healthz/live|${w}`] = { status: 200, cacheControl: '', body: 'ok' };
        r[`/healthz/ready|${w}`] = { status: bad && !invalidServed ? 503 : 200, cacheControl: '', body: '' };
        r[`/sign-in|${w}`] = { status: 200, cacheControl: '', body: 'sign in' };
        r[`/stories|${w}`] = w === 'right' && lastMode === 'normal' && (!bad || invalidServed) ? { status: 200, cacheControl: 'no-store', body: `<html>${mine.canary}</html>` } : { status: 307, cacheControl: 'no-store', body: '' };
        r[`/api/web/v1/me|${w}`] = { status: 404, cacheControl: '', body: '' };
      }
      void other;
      return { status: 0, stdout: JSON.stringify(r) };
    }
    return { status: 0, stdout: '' };
  };
  return {
    trace, run,
    deps: {
      run, runId: RUN, canarySeeds: ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd'], fixtureFile: '/x/fixture.mjs',
      makeTempDir: () => '/tmp/scratch', memAvailableGiB: () => 32, verifyArtifact: () => {},
      readTree: () => [{ path: 'server.js', data: Buffer.from('s') }, { path: '.next/static/a.js', data: Buffer.from('clean') }],
    },
  };
}

test('same artifact identity under two bindings, no foreign marker', async () => {
  const h = harness();
  const r = await qualify(h.deps, { confirmed: true });
  assert.deepEqual(r.failures, []);
  assert.equal(r.pass, true);
  assert.equal(r.bindings.a.imageId, r.bindings.b.imageId);
  assert.equal(r.bindings.a.imageId, IMG);
  const runs = h.trace.filter((t) => t[0] === 'docker' && t[1] === 'run');
  assert.ok(runs.every((t) => t.includes(IMG) && t[t.indexOf('--pull') + 1] === 'never'));
  assert.equal(h.trace.filter((t) => t[1] === 'build' || t[1] === 'tag').length, 0);
  assert.deepEqual(r.cleanup.refused, []);
});

test('invalid profile: zero upstream calls, refused readiness; served-when-invalid fails', async () => {
  const ok = await qualify(harness().deps, { confirmed: true });
  assert.equal(ok.invalid.length, 4);
  assert.ok(ok.invalid.every((c) => c.ok));
  const bad = await qualify(harness({ invalidServed: true }).deps, { confirmed: true });
  assert.ok(bad.failures.some((f) => f.startsWith('invalid:')));
});

test('dirty head refuses before any docker call; image drift detected', async () => {
  const d = harness({ dirty: true });
  await assert.rejects(qualify(d.deps, { confirmed: true }), QualificationError);
  assert.equal(d.trace.filter((t) => t[0] === 'docker' && t[1] !== 'rm').length, 0);
  const r = await qualify(harness({ imageDrift: true }).deps, { confirmed: true });
  assert.ok(r.failures.includes('image-identity-changed'));
});

test('cleanup removes only label-verified owned ids; foreign never removed', () => {
  const h = harness({ foreignLabel: true });
  const res = cleanup(h.deps, RUN, { containers: ['abc123abc123'], network: true }, names(RUN).network);
  assert.deepEqual(res.removed, []);
  assert.equal(res.refused.length, 2);
  assert.equal(h.trace.filter((t) => t[1] === 'rm' || (t[1] === 'network' && t[2] === 'rm')).length, 0);
  const ok = harness();
  const res2 = cleanup(ok.deps, RUN, { containers: ['abc123abc123'], network: true }, names(RUN).network);
  assert.equal(res2.removed.length, 2);
  assert.ok(!ok.trace.some((t) => t.includes('prune')));
});

test('fixture server: marked me, tag-gated lists, unexpected refused and counted', async () => {
  const cfg = parseFixtureArgs(['--mode=normal', '--tag=t1', '--cookie=ck', '--marker=MARK-1', '--port=0']);
  const { server, counts } = createFixture(cfg);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const ok = await fetch(`${base}/api/web/v1/me`, { headers: { cookie: 'offscreen_fixture_session=ck' } });
  assert.equal(ok.status, 200); assert.equal(ok.headers.get('x-offscreen-fixture-marker'), 'MARK-1');
  assert.equal((await fetch(`${base}/api/web/v1/me`)).status, 401);
  assert.deepEqual(await (await fetch(`${base}/api/web/v1/stories`, { headers: { cookie: 'offscreen_fixture_session=ck' } })).json(), { items: [], nextBefore: null });
  assert.deepEqual(await (await fetch(`${base}/api/web/v1/drafts`, { headers: { cookie: 'offscreen_fixture_session=ck' } })).json(), { items: [], nextCursor: null });
  assert.equal((await fetch(`${base}/api/other`)).status, 404);
  assert.equal(counts.unexpected, 1); assert.equal(counts.me, 2);
  assert.throws(() => parseFixtureArgs(['--mode=bogus', '--tag=t', '--cookie=c', '--marker=m']));
  await new Promise((r) => server.close(r));
});
