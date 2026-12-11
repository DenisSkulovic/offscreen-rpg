import assert from 'node:assert/strict';
import test from 'node:test';
import {
  BINDINGS,
  FOREIGN_NAMESPACE,
  PLANS,
  QualificationError,
  WEB_ALIAS,
  buildInvocation,
  cleanup,
  detectorSelfCheck,
  evaluateBinding,
  evaluateControl,
  evaluateInvalid,
  fixtureRunArgv,
  hashTreeEntries,
  names,
  networkCreateArgv,
  newRunId,
  ownedLabels,
  parseArgs,
  parseFixtureCounts,
  parseProbeOutput,
  peerRunArgv,
  qualify,
  removeContainer,
  scanForCanaries,
  webRunArgv,
} from './web-e1-artifact-qualification.mjs';
import {
  COUNT_KEYS,
  DELAY_MS,
  TAG_PATTERN,
  createFixture,
  parseFixtureArgs,
  viewerFor,
} from './web-e1-artifact-fixture.mjs';

process.env.APP_RELEASE_SKIP_DOCKER = '1';
const RUN = 'e1q-testrun-00000001';
const IMG = `sha256:${'a'.repeat(64)}`;
const CANARIES = {
  betterAuth: 'BA-BUILD-x1x1x1',
  github: 'GH-BUILD-x2x2x2',
  runtimeBetterAuth: 'BA-RUN-x3x3x3',
  runtimeGithub: 'GH-RUN-x4x4x4',
};
const ZERO = Object.fromEntries(COUNT_KEYS.map((k) => [k, 0]));
const ALL_CANARIES = [
  ...Object.values(CANARIES),
  BINDINGS.a.cookie,
  BINDINGS.b.cookie,
  BINDINGS.a.tag,
  BINDINGS.b.tag,
  BINDINGS.a.canary,
  BINDINGS.b.canary,
];

test('refuses without exact confirmation', async () => {
  for (const a of [
    [],
    ['--confirm-disposable'],
    ['--confirm-disposable', 'yes'],
    ['--x', 'next-e1-artifact'],
  ]) {
    assert.throws(
      () => parseArgs(a),
      (e) => e.code === 'confirmation-required',
    );
  }
  assert.deepEqual(parseArgs(['--confirm-disposable', 'next-e1-artifact']), {
    confirmed: true,
  });
  const trace = [];
  await assert.rejects(
    qualify(
      {
        run: (...a) => {
          trace.push(a);
          return { status: 0, stdout: '' };
        },
        runId: RUN,
      },
      { confirmed: false },
    ),
  );
  assert.equal(trace.length, 0);
});

test('bindings: distinct valid v1 player tags and canaries; foreign namespace is the dev namespace', () => {
  assert.match(BINDINGS.a.tag, TAG_PATTERN);
  assert.match(BINDINGS.b.tag, TAG_PATTERN);
  assert.notEqual(BINDINGS.a.tag, BINDINGS.b.tag);
  assert.notEqual(BINDINGS.a.canary, BINDINGS.b.canary);
  assert.equal(FOREIGN_NAMESPACE, 'offscreen-dev-99');
  assert.notEqual(FOREIGN_NAMESPACE, 'next-e1-zzz');
});

test('argv: owned labels, internal network, fixed aliases, no pull, no publish', () => {
  assert.deepEqual(ownedLabels(RUN), {
    'offscreen.qualification': 'next-e1-artifact',
    'offscreen.qualification.run': RUN,
  });
  assert.throws(() => ownedLabels('bad id'));
  assert.ok(networkCreateArgv(RUN).includes('--internal'));
  for (const b of ['a', 'b']) {
    const f = fixtureRunArgv({
      runId: RUN,
      imageId: IMG,
      network: names(RUN).network,
      binding: b,
      fixtureFile: '/x/f.mjs',
    });
    assert.equal(f[f.indexOf('--network-alias') + 1], BINDINGS[b].alias);
    assert.ok(
      f.includes(`--tag=${BINDINGS[b].tag}`) &&
        f.includes(`--canary=${BINDINGS[b].canary}`),
    );
    assert.ok(!f.some((a) => a.startsWith('--marker=')));
    assert.ok(
      f.includes('--pull') &&
        f[f.indexOf('--pull') + 1] === 'never' &&
        !f.includes('-p') &&
        !f.includes('--publish'),
    );
    assert.ok(f.includes(IMG));
  }
  const w = webRunArgv({
    runId: RUN,
    imageId: IMG,
    network: 'n',
    namespace: 'next-e1-a',
    canaries: CANARIES,
  });
  assert.ok(
    w.includes('OFFSCREEN_WEB_PROFILE=release-edge') &&
      w.includes('OFFSCREEN_WEB_API_NAMESPACE=next-e1-a') &&
      !w.includes('-p'),
  );
  assert.equal(w[w.indexOf('--network-alias') + 1], WEB_ALIAS);
  const peer = peerRunArgv({ runId: RUN, imageId: IMG, network: 'n' });
  assert.ok(
    peer.includes('--pull') &&
      !peer.includes('-p') &&
      peer.includes(`offscreen.qualification.run=${RUN}`),
  );
  assert.throws(() =>
    webRunArgv({
      runId: RUN,
      imageId: 'latest',
      network: 'n',
      namespace: 'x',
      canaries: CANARIES,
    }),
  );
  const b = buildInvocation(RUN, CANARIES);
  assert.ok(
    b.args.includes('API_PROXY_ORIGIN') &&
      !b.args.includes('--build-arg') &&
      b.args.includes(`OFFSCREEN_LAB_WEB_IMAGE=${names(RUN).image}`),
  );
});

test('canary detector: positive control for every needle, no false scan', () => {
  detectorSelfCheck(ALL_CANARIES);
  const hits = scanForCanaries(
    [
      { name: 'a', data: Buffer.from('xx BA-RUN-x3x3x3 yy') },
      { name: 'b', data: Buffer.from('clean chunk') },
    ],
    Object.values(CANARIES),
  );
  assert.deepEqual(hits, ['a']);
  assert.deepEqual(
    scanForCanaries(
      [{ name: 'c', data: Buffer.from('BA-RUN-x3') }],
      Object.values(CANARIES),
    ),
    [],
  );
  assert.throws(() => scanForCanaries([], ['short']));
});

test('tree hash is order independent, content sensitive, rejects escapes', () => {
  const e = [
    { path: 'b', data: Buffer.from('2') },
    { path: 'a', data: Buffer.from('1') },
  ];
  assert.equal(hashTreeEntries(e), hashTreeEntries([...e].reverse()));
  assert.notEqual(
    hashTreeEntries(e),
    hashTreeEntries([
      { path: 'a', data: Buffer.from('1') },
      { path: 'b', data: Buffer.from('3') },
    ]),
  );
  assert.throws(() =>
    hashTreeEntries([{ path: '../x', data: Buffer.from('') }]),
  );
  assert.throws(() =>
    hashTreeEntries([{ path: 'l', linkTarget: '/etc/passwd' }]),
  );
});

const entry = (status, body = '', extra = {}) => ({
  status,
  body,
  cacheControl: '',
  location: '',
  ms: 5,
  ...extra,
});
const completeProbe = (plan) =>
  JSON.stringify({
    results: Object.fromEntries(
      plan.map(([p, w]) => [`${p}|${w}`, entry(200)]),
    ),
    assets: {},
  });

test('parsers reject malformed or incomplete output', () => {
  assert.throws(
    () => parseProbeOutput('nope', PLANS.health),
    (e) => e.code === 'probe-output-malformed',
  );
  assert.throws(
    () =>
      parseProbeOutput(
        JSON.stringify({
          results: { bad: { status: 1, body: '' } },
          assets: {},
        }),
        PLANS.health,
      ),
    (e) => e.code === 'probe-output-incomplete',
  );
  const missing = JSON.parse(completeProbe(PLANS.health));
  delete missing.results['/sign-in|anon'];
  assert.throws(
    () => parseProbeOutput(JSON.stringify(missing), PLANS.health),
    (e) => e.code === 'probe-output-incomplete',
  );
  const extra = JSON.parse(completeProbe(PLANS.health));
  extra.results['/x|anon'] = entry(200);
  assert.throws(
    () => parseProbeOutput(JSON.stringify(extra), PLANS.health),
    (e) => e.code === 'probe-output-incomplete',
  );
  const broken = JSON.parse(completeProbe(PLANS.health));
  broken.results['/sign-in|anon'].ms = 'x';
  assert.throws(
    () => parseProbeOutput(JSON.stringify(broken), PLANS.health),
    (e) => e.code === 'probe-output-malformed',
  );
  assert.equal(
    Object.keys(
      parseProbeOutput(completeProbe(PLANS.health), PLANS.health).results,
    ).length,
    3,
  );
  assert.throws(() => parseFixtureCounts('{"me":1}'));
  assert.throws(() => parseFixtureCounts('null'));
  assert.equal(parseFixtureCounts(JSON.stringify(ZERO)).me, 0);
  assert.match(newRunId('abcdef0123', 1), /^e1q-/);
});

test('evaluators discriminate: zero upstream counts cannot certify successful private SSR', () => {
  const bindingA = BINDINGS.a;
  const ok = {
    results: Object.fromEntries(
      PLANS.full.map(([p, w]) => [`${p}|${w}`, entry(200)]),
    ),
    assets: { '/_next/static/a.js': entry(200, 'js') },
  };
  const set = (k, v) => {
    ok.results[k] = v;
  };
  set(
    '/stories|right',
    entry(200, `<h1>${bindingA.canary}</h1>`, {
      cacheControl: 'private, no-store',
    }),
  );
  set('/stories|rsc', entry(200, `1:${bindingA.canary}`));
  set('/stories|anon', entry(307, '', { location: '/sign-in' }));
  set('/stories|wrong', entry(307, '', { location: '/sign-in' }));
  for (const w of ['anon', 'wrong', 'right'])
    set(`/api/web/v1/me|${w}`, entry(404));
  const good = { ...ZERO, me: 2, stories: 2, drafts: 2 };
  assert.deepEqual(evaluateBinding('a', ok, good, 'b'), []);
  assert.ok(
    evaluateBinding('a', ok, ZERO, 'b').includes(
      'upstream-count-missing:stories',
    ),
  );
  assert.ok(
    evaluateBinding('a', ok, { ...good, drafts: 0 }, 'b').includes(
      'upstream-count-missing:drafts',
    ),
  );
  assert.ok(
    evaluateBinding('a', ok, { ...good, unexpected: 1 }, 'b').includes(
      'unexpected-upstream-path',
    ),
  );
  assert.ok(
    evaluateBinding('a', { ...ok, assets: {} }, good, 'b').includes(
      'assets-missing',
    ),
  );
  assert.ok(
    evaluateBinding(
      'a',
      { ...ok, assets: { '/x': entry(0) } },
      good,
      'b',
    ).includes('asset-fetch-failed'),
  );
  set('/stories|wrong', entry(200, bindingA.canary));
  assert.ok(
    evaluateBinding('a', ok, good, 'b').some((f) =>
      f.startsWith('unauthenticated-not-refused:wrong'),
    ),
  );
  assert.ok(evaluateBinding('a', ok, good, 'b').includes('private-leak:wrong'));
  set('/stories|wrong', entry(307, '', { location: '/sign-in' }));
  set('/sign-in|anon', entry(200, BINDINGS.b.tag));
  assert.ok(
    evaluateBinding('a', ok, good, 'b').includes(
      'foreign-marker:/sign-in|anon',
    ),
  );
  // Invalid binding: readiness must be exactly 503 and zero requests of ANY class.
  const inv = {
    results: {
      '/healthz/live|anon': entry(200),
      '/healthz/ready|anon': entry(503),
      '/stories|right': entry(500, 'x'),
    },
    assets: {},
  };
  assert.deepEqual(evaluateInvalid(inv, ZERO), []);
  assert.deepEqual(
    evaluateInvalid(
      { ...inv, results: { ...inv.results, '/healthz/ready|anon': entry(0) } },
      ZERO,
    ),
    ['ready-not-503'],
  );
  assert.deepEqual(evaluateInvalid(inv, { ...ZERO, me: 1 }), [
    'upstream-called',
  ]);
  // Redirect trap needs an observed, untouched second host.
  const ctl = {
    results: {
      '/healthz/live|anon': entry(200),
      '/stories|right': entry(500, 'x'),
    },
    assets: {},
  };
  assert.deepEqual(
    evaluateControl('redirect', ctl, { ...ZERO, me: 1 }, ZERO),
    [],
  );
  assert.deepEqual(
    evaluateControl('redirect', ctl, { ...ZERO, me: 1 }, undefined),
    ['redirect-target-not-observed'],
  );
  assert.deepEqual(
    evaluateControl('redirect', ctl, { ...ZERO, me: 1 }, { ...ZERO, me: 1 }),
    ['redirect-target-requested'],
  );
  assert.ok(
    evaluateControl('denied', ctl, ZERO, undefined).includes(
      'upstream-not-reached',
    ),
  );
  assert.ok(
    evaluateControl(
      'delay',
      ctl,
      { ...ZERO, me: 1, stories: 1 },
      undefined,
    ).includes('delay-not-exercised'),
  );
  const slow = {
    ...ctl,
    results: {
      ...ctl.results,
      '/stories|right': entry(500, '', { ms: 10_000 }),
    },
  };
  assert.ok(
    evaluateControl(
      'delay',
      slow,
      { ...ZERO, me: 1, delayed: 2 },
      undefined,
    ).includes('refusal-not-bounded'),
  );
  const bounded = {
    ...ctl,
    results: { ...ctl.results, '/stories|right': entry(500, '', { ms: 5200 }) },
  };
  assert.deepEqual(
    evaluateControl(
      'delay',
      bounded,
      { ...ZERO, me: 1, stories: 1, drafts: 1, delayed: 2 },
      undefined,
    ),
    [],
  );
  const leaked = {
    ...ctl,
    results: { ...ctl.results, '/stories|right': entry(200, bindingA.canary) },
  };
  assert.ok(
    evaluateControl('unmarked', leaked, { ...ZERO, me: 1 }, undefined).includes(
      'private-leak',
    ),
  );
});

/**
 * Stateful docker simulator. Fixtures keep real per-class counters that the simulated web increments exactly as the
 * actual SSR would, so a green result needs positive upstream counts rather than a canned zero.
 */
function harness(opts = {}) {
  const {
    dirty = false,
    foreignLabel = false,
    imageDrift = false,
    failRm = new Set(),
    failNetworkRm = false,
    probeExecFails = false,
    dropProbeKey = null,
    fixtureNeverReady = false,
    webNotReadyPolls = 0,
    assetLeak = null,
    logLeak = null,
    followRedirect = false,
    containerImage = IMG,
    absentUnhealthy = false,
    lyingCounts = false,
    foreignOnly = new Set(),
  } = opts;
  const trace = [];
  const sleeps = [];
  const containers = new Map();
  let n = 0;
  let inspectN = 0;
  let readyPolls = 0;
  const label = (id) =>
    foreignLabel || foreignOnly.has(id) ? 'other-run\n' : `${RUN}\n`;
  const run = (cmd, args) => {
    trace.push([cmd, ...args]);
    if (cmd === 'git')
      return {
        status: 0,
        stdout: args[0] === 'status' ? (dirty ? ' M x' : '') : 'deadbeef\n',
      };
    if (cmd === 'env') return { status: 0, stdout: '' };
    const sub = args[0];
    if (sub === 'image') {
      inspectN += 1;
      return {
        status: 0,
        stdout: JSON.stringify([
          {
            Id: imageDrift && inspectN > 1 ? `sha256:${'b'.repeat(64)}` : IMG,
            RootFS: { Layers: ['l1', 'l2'] },
          },
        ]),
      };
    }
    if (sub === 'create' || sub === 'run') {
      n += 1;
      const id = n.toString(16).padStart(12, '0');
      const isFixture = args.includes('/fixture/api.mjs');
      const kind =
        sub === 'create'
          ? 'created'
          : isFixture
            ? 'fixture'
            : args.some((a) => String(a).startsWith('setInterval'))
              ? 'peer'
              : 'web';
      const mode = (
        args.find((a) => typeof a === 'string' && a.startsWith('--mode=')) ??
        '--mode=normal'
      ).slice(7);
      const tag = args
        .find((a) => typeof a === 'string' && a.startsWith('--tag='))
        ?.slice(6);
      const binding =
        tag === BINDINGS.a.tag ? 'a' : tag === BINDINGS.b.tag ? 'b' : undefined;
      const env = Object.fromEntries(
        args
          .filter((_, i) => args[i - 1] === '-e')
          .map((e) => e.split(/=(.*)/s).slice(0, 2)),
      );
      containers.set(id, { id, kind, mode, binding, env, counts: { ...ZERO } });
      return { status: 0, stdout: `${id}\n` };
    }
    if (sub === 'network' && args[1] === 'inspect')
      return { status: 0, stdout: label('network') };
    if (sub === 'network' && args[1] === 'rm')
      return { status: failNetworkRm ? 1 : 0, stdout: '' };
    if (sub === 'network' || sub === 'cp') return { status: 0, stdout: '' };
    if (sub === 'rm') {
      const id = args[2];
      if (failRm.has(id)) return { status: 1, stdout: '' };
      containers.delete(id);
      return { status: 0, stdout: '' };
    }
    if (sub === 'container' && args[1] === 'inspect') {
      const id = args[args.length - 1];
      return containers.has(id) || id.startsWith('abc')
        ? { status: 0, stdout: label(id) }
        : { status: 1, stdout: '' };
    }
    if (sub === 'inspect') return { status: 0, stdout: `${containerImage}\n` };
    if (sub === 'logs') {
      const c = containers.get(args[1]);
      return {
        status: 0,
        stdout: c?.kind === 'web' && logLeak ? `log ${logLeak}\n` : 'ready\n',
        stderr: '',
      };
    }
    if (sub === 'exec') return exec(args);
    return { status: 0, stdout: '' };
  };
  const fixtureFor = (binding) =>
    [...containers.values()].find(
      (c) => c.kind === 'fixture' && c.binding === binding,
    );
  const exec = (args) => {
    const c = containers.get(args[1]);
    const script = args[args.length - 1];
    if (!c) return { status: 1, stdout: '' };
    if (script.includes('__counts'))
      return {
        status: 0,
        stdout: `${fixtureNeverReady ? 'null' : JSON.stringify(lyingCounts ? ZERO : c.counts)}\n`,
      };
    if (script.includes('const plan=')) {
      if (probeExecFails) return { status: 1, stdout: '' };
      return {
        status: 0,
        stdout: `${JSON.stringify(simulateProbe(c, script))}\n`,
      };
    }
    if (script.includes('/healthz/live')) {
      readyPolls += 1;
      return {
        status: 0,
        stdout: JSON.stringify({
          status: readyPolls <= webNotReadyPolls ? 0 : 200,
        }),
      };
    }
    return { status: 1, stdout: '' };
  };
  const nsBinding = (env) =>
    env.OFFSCREEN_WEB_API_NAMESPACE === BINDINGS.a.namespace
      ? 'a'
      : env.OFFSCREEN_WEB_API_NAMESPACE === BINDINGS.b.namespace
        ? 'b'
        : null;
  function simulateProbe(c, script) {
    const plan = JSON.parse(/const plan=(\[.*?\]);const c=/s.exec(script)[1]);
    const web =
      c.kind === 'peer'
        ? [...containers.values()].find((x) => x.kind === 'web')
        : c;
    const binding = nsBinding(web.env);
    const valid =
      web.env.OFFSCREEN_WEB_PROFILE === 'release-edge' && binding !== null;
    const own = binding ? BINDINGS[binding] : null;
    const api = binding ? fixtureFor(binding) : undefined;
    const results = {};
    for (const [u, w] of plan) {
      const cookieOk = w === 'right' || w === 'rsc';
      let r;
      if (u === '/healthz/live') r = entry(200);
      else if (u === '/healthz/ready')
        r = entry(valid && !absentUnhealthy ? 200 : valid ? 0 : 503);
      else if (u === '/sign-in')
        r = entry(
          200,
          '<html>sign in <script src="/_next/static/chunks/app.js"></script></html>',
        );
      else if (u === '/api/web/v1/me') r = entry(404);
      else if (!valid || !api) r = entry(500, 'unavailable');
      else {
        api.counts.me += 1;
        if (
          ['redirect', 'denied', 'unmarked', 'ownerless'].includes(api.mode)
        ) {
          if (api.mode === 'denied') api.counts.refused += 1;
          if (api.mode === 'redirect' && followRedirect)
            fixtureFor('b').counts.me += 1;
          r = entry(500, 'error');
        } else if (!cookieOk) {
          api.counts.refused += 1;
          r = entry(307, '', { location: '/sign-in' });
        } else {
          api.counts.stories += 1;
          api.counts.drafts += 1;
          if (api.mode === 'delay') {
            api.counts.delayed += 2;
            r = entry(500, 'error', { ms: 5100 });
          } else if (w === 'rsc')
            r = entry(
              200,
              `1:{"viewer":"Player ${own.canary}","tag":"${own.tag}"}`,
            );
          else
            r = entry(
              200,
              `<html><script src="/_next/static/chunks/app.js"></script><p>Player ${own.canary}</p><i>${own.tag}</i></html>`,
              { cacheControl: 'private, no-cache, no-store' },
            );
        }
      }
      results[`${u}|${w}`] = r;
    }
    if (dropProbeKey) delete results[dropProbeKey];
    const assets = {};
    if (/if\(true\)/.test(script))
      assets['/_next/static/chunks/app.js'] = entry(
        200,
        assetLeak ? `js ${assetLeak}` : 'clean js',
      );
    return { results, assets };
  }
  return {
    trace,
    sleeps,
    containers,
    run,
    deps: {
      run,
      runId: RUN,
      canarySeeds: ['aaaaaa', 'bbbbbb', 'cccccc', 'dddddd'],
      fixtureFile: '/x/fixture.mjs',
      sleep: (ms) => sleeps.push(ms),
      makeTempDir: () => '/tmp/scratch',
      memAvailableGiB: () => 32,
      verifyArtifact: () => {
        void 0;
      },
      readTree: () => [
        { path: 'server.js', data: Buffer.from('s') },
        { path: '.next/static/a.js', data: Buffer.from('clean') },
      ],
    },
  };
}

test('green: same immutable artifact under two bindings with positive upstream counts and clean scans', async () => {
  const h = harness();
  const r = await qualify(h.deps, { confirmed: true });
  assert.deepEqual(r.failures, []);
  assert.equal(r.pass, true);
  assert.equal(r.bindings.a.imageId, r.bindings.b.imageId);
  assert.equal(r.bindings.a.imageId, IMG);
  for (const b of ['a', 'b']) {
    assert.ok(
      r.bindings[b].counts.me >= 1 &&
        r.bindings[b].counts.stories >= 1 &&
        r.bindings[b].counts.drafts >= 1,
    );
    assert.ok(r.bindings[b].assets >= 1);
  }
  const runs = h.trace.filter((t) => t[0] === 'docker' && t[1] === 'run');
  assert.ok(
    runs.every(
      (t) => t.includes(IMG) && t[t.indexOf('--pull') + 1] === 'never',
    ),
  );
  assert.equal(
    h.trace.filter((t) => t[1] === 'build' || t[1] === 'tag').length,
    0,
  );
  assert.equal(r.cleanup.ok, true);
  assert.deepEqual(r.cleanup.custody, []);
  assert.equal(h.containers.size, 0);
  assert.ok(!h.trace.some((t) => t.includes('prune')));
  assert.equal(r.health.upstreamAbsent.ok, true);
  // Health was observed (locally and through a peer) before any fixture was started.
  const firstFixture = h.trace.findIndex(
    (t) => t[1] === 'run' && t.includes('/fixture/api.mjs'),
  );
  const absentProbes = h.trace
    .slice(0, firstFixture)
    .filter((t) => t[1] === 'exec' && t[t.length - 1].includes('const plan='));
  assert.equal(absentProbes.length, 2);
  assert.ok(
    absentProbes.some((t) => t[t.length - 1].includes(`${WEB_ALIAS}:3000`)),
  );
});

test('invalid profiles use the dev namespace for the foreign case, refuse readiness and touch no upstream', async () => {
  const h = harness();
  const r = await qualify(h.deps, { confirmed: true });
  assert.equal(r.invalid.length, 4);
  assert.ok(r.invalid.every((c) => c.ok));
  const envs = h.trace
    .filter((t) => t[1] === 'run')
    .flatMap((t) =>
      t.filter((a) => String(a).startsWith('OFFSCREEN_WEB_API_NAMESPACE=')),
    );
  assert.ok(envs.includes(`OFFSCREEN_WEB_API_NAMESPACE=${FOREIGN_NAMESPACE}`));
  assert.ok(!envs.includes('OFFSCREEN_WEB_API_NAMESPACE=next-e1-zzz'));
});

test('redirect control starts the second owned host and requires zero requests there; a followed redirect fails', async () => {
  const h = harness();
  const ok = await qualify(h.deps, { confirmed: true });
  assert.equal(ok.controls.redirect.ok, true);
  assert.deepEqual(ok.controls.redirect.targetCounts, ZERO);
  const runs = h.trace.filter((t) => t[1] === 'run');
  const at = runs.findIndex((t) => t.includes('--mode=redirect'));
  assert.ok(at >= 0);
  const second = runs.slice(at + 1).find((t) => t.includes('/fixture/api.mjs'));
  assert.equal(second[second.indexOf('--network-alias') + 1], BINDINGS.b.alias);
  assert.equal(
    runs[at][runs[at].indexOf('--other-host=' + BINDINGS.b.alias)],
    `--other-host=${BINDINGS.b.alias}`,
  );
  const bad = await qualify(harness({ followRedirect: true }).deps, {
    confirmed: true,
  });
  assert.equal(bad.pass, false);
  assert.ok(
    bad.failures.includes('control:redirect:redirect-target-requested'),
  );
});

test('control upstreams: bounded refusal with the upstream actually reached', async () => {
  const r = await qualify(harness().deps, { confirmed: true });
  assert.equal(r.controls.delay.ok, true);
  assert.ok(
    r.controls.delay.counts.delayed >= 1 && r.controls.delay.counts.me >= 1,
  );
  for (const mode of ['redirect', 'denied', 'unmarked', 'ownerless'])
    assert.equal(r.controls[mode].ok, true, mode);
});

test('fail closed: lying zero counts, failed exec, incomplete output and unreachable startup cannot pass', async () => {
  const lying = await qualify(harness({ lyingCounts: true }).deps, {
    confirmed: true,
  });
  assert.equal(lying.pass, false);
  assert.ok(
    lying.failures.some((f) => f.includes('upstream-count-missing:stories')),
  );
  const exec = await qualify(harness({ probeExecFails: true }).deps, {
    confirmed: true,
  });
  assert.equal(exec.pass, false);
  assert.ok(exec.failures.includes('fatal:probe-exec-failed'));
  assert.equal(exec.cleanup.ok, true);
  const missing = await qualify(
    harness({ dropProbeKey: '/stories|rsc' }).deps,
    { confirmed: true },
  );
  assert.equal(missing.pass, false);
  assert.ok(missing.failures.includes('fatal:probe-output-incomplete'));
  const never = harness({ fixtureNeverReady: true });
  const nr = await qualify(never.deps, { confirmed: true });
  assert.ok(nr.failures.includes('fatal:fixture-not-ready'));
  assert.equal(nr.pass, false);
  assert.ok(never.sleeps.length >= 100);
  const absent = await qualify(harness({ absentUnhealthy: true }).deps, {
    confirmed: true,
  });
  assert.equal(absent.pass, false);
  assert.ok(absent.failures.some((f) => f.startsWith('health-absent:')));
});

test('startup races are polled, not treated as refusals', async () => {
  const h = harness({ webNotReadyPolls: 3 });
  const r = await qualify(h.deps, { confirmed: true });
  assert.equal(r.pass, true);
  assert.deepEqual(h.sleeps.slice(0, 3), [500, 500, 500]);
});

test('canary scans cover static assets, diagnostics and public responses; positive controls stay separate', async () => {
  const asset = await qualify(harness({ assetLeak: BINDINGS.b.canary }).deps, {
    confirmed: true,
  });
  assert.equal(asset.pass, false);
  assert.ok(
    asset.failures.some((f) => f.startsWith('public-or-diagnostic-leak')),
  );
  const secret = await qualify(harness({ logLeak: 'BA-RUN-cccccc' }).deps, {
    confirmed: true,
  });
  assert.ok(
    secret.failures.some((f) => f.startsWith('public-or-diagnostic-leak')),
  );
  const cookie = await qualify(harness({ logLeak: BINDINGS.a.cookie }).deps, {
    confirmed: true,
  });
  assert.ok(
    cookie.failures.some((f) => f.startsWith('public-or-diagnostic-leak')),
  );
  // The authorized positive response legitimately carries its own canary and tag without failing the scans.
  const clean = await qualify(harness().deps, { confirmed: true });
  assert.equal(clean.scans.publicLeaks, 0);
  assert.ok(clean.scans.authorizedBuffers >= 4);
});

test('dirty head refuses before any docker call; image drift and container image mismatch detected', async () => {
  const d = harness({ dirty: true });
  const dirty = await qualify(d.deps, { confirmed: true });
  assert.ok(dirty.failures.includes('fatal:dirty-or-unreadable-head'));
  assert.equal(dirty.pass, false);
  assert.equal(d.trace.filter((t) => t[0] === 'docker').length, 0);
  const r = await qualify(harness({ imageDrift: true }).deps, {
    confirmed: true,
  });
  assert.ok(r.failures.includes('image-identity-changed'));
  const mismatch = await qualify(
    harness({ containerImage: `sha256:${'c'.repeat(64)}` }).deps,
    { confirmed: true },
  );
  assert.ok(mismatch.failures.includes('fatal:container-image-mismatch'));
});

test('removal is label-verified on every path, exit-checked, and failed removals stay in custody', async () => {
  // Foreign label on the mid-run stop path: never removed, reported, receipt cannot pass.
  const foreign = harness({ foreignLabel: true });
  const f = await qualify(foreign.deps, { confirmed: true });
  assert.equal(f.pass, false);
  assert.equal(foreign.trace.filter((t) => t[1] === 'rm').length, 0);
  assert.ok(f.cleanup.refused.length >= 1 && f.cleanup.ok === false);
  // A failed rm -f keeps the container in custody and makes cleanup uncertain; the network is then not removed.
  const stuck = harness({ failRm: new Set(['000000000006']) });
  const s = await qualify(stuck.deps, { confirmed: true });
  assert.equal(s.pass, false);
  assert.ok(s.failures.includes('container-failed'));
  assert.ok(
    s.cleanup.failed.includes('000000000006') &&
      s.cleanup.custody.includes('000000000006'),
  );
  assert.equal(s.cleanup.ok, false);
  assert.ok(s.cleanup.custody.includes(names(RUN).network));
  assert.ok(!s.cleanup.removed.includes(names(RUN).network));
  // Network removal exit is checked.
  const net = await qualify(harness({ failNetworkRm: true }).deps, {
    confirmed: true,
  });
  assert.equal(net.pass, false);
  assert.ok(
    net.cleanup.failed.includes(names(RUN).network) &&
      net.cleanup.custody.includes(names(RUN).network),
  );
  // Single removal helper.
  const one = harness({ foreignOnly: new Set(['abc123abc123']) });
  assert.equal(removeContainer(one.deps, RUN, 'abc123abc123'), 'refused');
  assert.equal(one.trace.filter((t) => t[1] === 'rm').length, 0);
});

test('cleanup removes only label-verified owned ids; foreign never removed', () => {
  const h = harness({ foreignLabel: true });
  const res = cleanup(
    h.deps,
    RUN,
    { containers: ['abc123abc123'], network: true },
    names(RUN).network,
  );
  assert.deepEqual(res.removed, []);
  assert.equal(res.refused.length, 1);
  assert.equal(res.ok, false);
  assert.equal(
    h.trace.filter(
      (t) => t[1] === 'rm' || (t[1] === 'network' && t[2] === 'rm'),
    ).length,
    0,
  );
  const ok = harness();
  const res2 = cleanup(
    ok.deps,
    RUN,
    { containers: ['abc123abc123'], network: true },
    names(RUN).network,
  );
  assert.equal(res2.removed.length, 2);
  assert.equal(res2.ok, true);
  assert.ok(!ok.trace.some((t) => t.includes('prune')));
});

// ---- real local fixture over HTTP ------------------------------------------------------------------------------
const FIX = (extra = {}) => ({
  mode: 'normal',
  tag: BINDINGS.a.tag,
  cookie: 'ck-value',
  canary: BINDINGS.a.canary,
  otherHost: 'other.invalid',
  ...extra,
});
async function serve(config) {
  const f = createFixture(config);
  await new Promise((r) => f.server.listen(0, '127.0.0.1', r));
  return {
    ...f,
    base: `http://127.0.0.1:${f.server.address().port}`,
    close: () =>
      new Promise((r) => {
        f.server.closeAllConnections?.();
        f.server.close(r);
      }),
  };
}
const COOKIE = { cookie: 'offscreen_fixture_session=ck-value' };

test('fixture args: valid v1 tag required, obsolete marker rejected', () => {
  const ok = parseFixtureArgs([
    '--mode=normal',
    `--tag=${BINDINGS.a.tag}`,
    '--cookie=c',
    '--canary=CANARY-A-7f3c1e',
    '--port=0',
  ]);
  assert.equal(ok.canary, 'CANARY-A-7f3c1e');
  assert.throws(() =>
    parseFixtureArgs([
      '--mode=normal',
      '--tag=player-tag-a',
      '--cookie=c',
      '--canary=x',
    ]),
  );
  assert.throws(() =>
    parseFixtureArgs([
      '--mode=normal',
      `--tag=${BINDINGS.a.tag}`,
      '--cookie=c',
      '--marker=x',
    ]),
  );
  assert.throws(() =>
    parseFixtureArgs([
      '--mode=bogus',
      `--tag=${BINDINGS.a.tag}`,
      '--cookie=c',
      '--canary=x',
    ]),
  );
  assert.throws(() =>
    parseFixtureArgs([
      '--mode=redirect',
      `--tag=${BINDINGS.a.tag}`,
      '--cookie=c',
      '--canary=x',
    ]),
  );
});

test('fixture wire contract: protocol marker everywhere, owner on admitted success only, viewer carries the canary', async () => {
  const s = await serve(FIX());
  try {
    const me = await fetch(`${s.base}/api/web/v1/me`, { headers: COOKIE });
    assert.equal(me.status, 200);
    assert.equal(me.headers.get('x-offscreen-web-protocol'), '1');
    assert.equal(me.headers.get('x-offscreen-owner'), BINDINGS.a.tag);
    assert.match(
      me.headers.get('x-offscreen-owner'),
      /^v1\.(player|staff)\.[0-9a-f]{64}$/,
    );
    assert.deepEqual(await me.json(), viewerFor(FIX()));
    assert.ok(viewerFor(FIX()).name.includes(BINDINGS.a.canary));
    assert.notEqual(
      viewerFor(FIX()).id,
      viewerFor(FIX({ tag: BINDINGS.b.tag, canary: BINDINGS.b.canary })).id,
    );
    for (const [path, shape] of [
      ['stories', { items: [], nextBefore: null }],
      ['drafts', { items: [], nextCursor: null }],
    ]) {
      const ok = await fetch(`${s.base}/api/web/v1/${path}`, {
        headers: { ...COOKIE, 'x-offscreen-owner': BINDINGS.a.tag },
      });
      assert.equal(ok.status, 200);
      assert.equal(ok.headers.get('x-offscreen-owner'), BINDINGS.a.tag);
      assert.deepEqual(await ok.json(), shape);
    }
    // Observational /me needs only the cookie; no cookie is a marked 401 with no owner header.
    const anon = await fetch(`${s.base}/api/web/v1/me`);
    assert.equal(anon.status, 401);
    assert.equal(anon.headers.get('x-offscreen-web-protocol'), '1');
    assert.equal(anon.headers.get('x-offscreen-owner'), null);
    // Lists need BOTH: cookie alone, tag alone and the other binding's tag are all refused, marked, ownerless.
    const cookieOnly = await fetch(`${s.base}/api/web/v1/stories`, {
      headers: COOKIE,
    });
    assert.equal(cookieOnly.status, 409);
    assert.deepEqual(await cookieOnly.json(), { code: 'web_owner_changed' });
    assert.equal(cookieOnly.headers.get('x-offscreen-owner'), null);
    const wrongTag = await fetch(`${s.base}/api/web/v1/drafts`, {
      headers: { ...COOKIE, 'x-offscreen-owner': BINDINGS.b.tag },
    });
    assert.equal(wrongTag.status, 409);
    assert.equal(wrongTag.headers.get('x-offscreen-owner'), null);
    const tagOnly = await fetch(`${s.base}/api/web/v1/stories`, {
      headers: { 'x-offscreen-owner': BINDINGS.a.tag },
    });
    assert.equal(tagOnly.status, 401);
    assert.equal(tagOnly.headers.get('x-offscreen-owner'), null);
    assert.equal(tagOnly.headers.get('x-offscreen-web-protocol'), '1');
    const wrongCookie = await fetch(`${s.base}/api/web/v1/me`, {
      headers: { cookie: 'offscreen_fixture_session=nope' },
    });
    assert.equal(wrongCookie.status, 401);
    assert.equal(
      (await fetch(`${s.base}/api/other`, { headers: COOKIE })).status,
      404,
    );
    assert.deepEqual(s.counts, {
      me: 3,
      stories: 3,
      drafts: 2,
      unexpected: 1,
      refused: 6,
      delayed: 0,
    });
    assert.equal((await (await fetch(`${s.base}/__counts`)).json()).me, 3); // the counts route is not counted
  } finally {
    await s.close();
  }
});

test('fixture control modes: unmarked, ownerless, denied, redirect', async () => {
  const unmarked = await serve(FIX({ mode: 'unmarked' }));
  const um = await fetch(`${unmarked.base}/api/web/v1/me`, { headers: COOKIE });
  assert.equal(um.status, 200);
  assert.equal(um.headers.get('x-offscreen-web-protocol'), null);
  await unmarked.close();
  const ownerless = await serve(FIX({ mode: 'ownerless' }));
  const ol = await fetch(`${ownerless.base}/api/web/v1/me`, {
    headers: COOKIE,
  });
  assert.equal(ol.status, 200);
  assert.equal(ol.headers.get('x-offscreen-web-protocol'), '1');
  assert.equal(ol.headers.get('x-offscreen-owner'), null);
  await ownerless.close();
  const denied = await serve(FIX({ mode: 'denied' }));
  const dn = await fetch(`${denied.base}/api/web/v1/me`, { headers: COOKIE });
  assert.equal(dn.status, 403);
  assert.equal(dn.headers.get('x-offscreen-web-protocol'), '1');
  assert.equal(dn.headers.get('x-offscreen-owner'), null);
  await denied.close();
  const redirect = await serve(FIX({ mode: 'redirect' }));
  const rd = await fetch(`${redirect.base}/api/web/v1/me`, {
    headers: COOKIE,
    redirect: 'manual',
  });
  assert.equal(rd.status, 302);
  assert.equal(
    rd.headers.get('location'),
    'http://other.invalid:3001/api/web/v1/me',
  );
  assert.equal(rd.headers.get('x-offscreen-owner'), null);
  await redirect.close();
});

test('fixture delay: valid marked owner response, late body, valid eventual JSON', async () => {
  assert.ok(DELAY_MS > 5000, 'must exceed the 5 s nest-reader deadline');
  const s = await serve(FIX({ mode: 'delay', delayMs: 300 }));
  try {
    const me = await fetch(`${s.base}/api/web/v1/me`, { headers: COOKIE });
    assert.equal(me.status, 200);
    await me.json(); // bootstrap itself is prompt and valid
    const t0 = Date.now();
    const res = await fetch(`${s.base}/api/web/v1/stories`, {
      headers: { ...COOKIE, 'x-offscreen-owner': BINDINGS.a.tag },
    });
    const headersAt = Date.now() - t0;
    assert.equal(res.status, 200);
    assert.equal(res.headers.get('x-offscreen-web-protocol'), '1');
    assert.equal(res.headers.get('x-offscreen-owner'), BINDINGS.a.tag);
    assert.ok(headersAt < 250, 'headers arrive before the delayed body');
    const text = await res.text();
    assert.ok(Date.now() - t0 >= 280, 'body arrived late');
    assert.deepEqual(JSON.parse(text), { items: [], nextBefore: null });
    assert.equal(s.counts.delayed, 1);
  } finally {
    await s.close();
  }
});

test('QualificationError carries a code', () => {
  assert.equal(new QualificationError('x').code, 'x');
});
