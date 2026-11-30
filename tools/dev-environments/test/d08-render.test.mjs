import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';
import {
  applyOwnedSlotWorkloads,
  reconcileDevSlot,
} from '../src/application/dev-slot-startup.mjs';
import {
  D08_API_ENV,
  D08_LAUNCH_ANNOTATION,
  D08_LAUNCH_ENV,
  D08_NAMESPACE_ENV,
  D08_PORT_ENV,
  D08_WEB_ENV,
  encodeD08Handoff,
} from '../src/domain/d08-fixture.mjs';
import {
  renderDevSlotAppGraph,
  renderTiltDeploymentDocuments,
  selectColdStartDocuments,
} from '../src/rendering/dev-slot-app-graph.mjs';
import { projectDevSlot } from '../src/rendering/dev-slot-project.mjs';

const SLOT = 'dev-1';
const NAMESPACE = 'offscreen-dev-1';
const GAME_PORT = 3100;
const TILT_PORT = 14001;
const CHECKOUT = '/canonical/checkout';
const ALPHA = 'alpha-account-secret';
const BETA = 'beta-account-secret';
const LAUNCH = '11111111-1111-4111-8111-111111111111';
const NS_UID = '22222222-2222-4222-8222-222222222222';
const API_UID = '33333333-3333-4333-8333-333333333333';
const WEB_UID = '44444444-4444-4444-8444-444444444444';
const RESERVED = [D08_API_ENV, D08_WEB_ENV, D08_NAMESPACE_ENV, D08_PORT_ENV];

const clone = (v) => JSON.parse(JSON.stringify(v));
const ports = { game: GAME_PORT };
const input = { schemaReady: true, ports };
const deployment = (docs, name) =>
  docs.find((d) => d.kind === 'Deployment' && d.metadata.name === name);
const envOf = (doc) => doc.spec.template.spec.containers[0].env;
const refuses = (fn) => assert.throws(fn, { code: 'd08-render' });

test('selectColdStartDocuments excludes a retained Deployment, never its zero template', () => {
  const cold = renderDevSlotAppGraph(SLOT, input, {
    d08ColdZero: true,
  }).documents;
  const all = selectColdStartDocuments(cold, []);
  assert.equal(deployment(all, 'game-api').spec.replicas, 0);
  assert.equal(deployment(all, 'game-web').spec.replicas, 0);
  const kept = selectColdStartDocuments(cold, ['game-api', 'game-web']);
  const names = kept
    .filter((d) => d.kind === 'Deployment')
    .map((d) => d.metadata.name);
  assert.equal(names.includes('game-api'), false);
  assert.equal(names.includes('game-web'), false);
  assert.equal(names.includes('game-authority'), true);
  assert.equal(
    kept.some((d) => d.kind === 'Namespace'),
    false,
  );
});

test('d08ColdZero zeroes only API/web; the ordinary graph is identical without it', () => {
  const ordinary = renderDevSlotAppGraph(SLOT, input);
  assert.deepEqual(renderDevSlotAppGraph(SLOT, input, {}), ordinary);
  assert.deepEqual(
    renderDevSlotAppGraph(SLOT, input, { d08ColdZero: false }),
    ordinary,
  );
  assert.notEqual(deployment(ordinary.documents, 'game-api').spec.replicas, 0);

  const cold = renderDevSlotAppGraph(SLOT, input, { d08ColdZero: true });
  assert.equal(deployment(cold.documents, 'game-api').spec.replicas, 0);
  assert.equal(deployment(cold.documents, 'game-web').spec.replicas, 0);
  // Everything but those two replica counts equals the ordinary graph.
  const reverted = clone(cold);
  for (const name of ['game-api', 'game-web'])
    deployment(reverted.documents, name).spec.replicas = deployment(
      ordinary.documents,
      name,
    ).spec.replicas;
  assert.deepEqual(reverted, ordinary);
  const text = JSON.stringify(cold);
  for (const name of [...RESERVED, D08_LAUNCH_ANNOTATION])
    assert.equal(text.includes(name), false, name);
});

test('applyOwnedSlotWorkloads refuses d08-cold for any enabled-looking template before any kubectl', async () => {
  const cold = renderDevSlotAppGraph(SLOT, input, { d08ColdZero: true });
  const ordinary = renderDevSlotAppGraph(SLOT, input);
  const record = { slotId: SLOT, namespace: NAMESPACE, ports };
  const enabledEnv = clone(cold.documents);
  envOf(deployment(enabledEnv, 'game-web')).push({
    name: D08_WEB_ENV,
    value: '{}',
  });
  const annotated = clone(cold.documents);
  deployment(annotated, 'game-api').spec.template.metadata.annotations = {
    [D08_LAUNCH_ANNOTATION]: LAUNCH,
  };
  const metaAnnotated = clone(cold.documents);
  deployment(metaAnnotated, 'game-api').metadata.annotations = {
    [D08_LAUNCH_ANNOTATION]: LAUNCH,
  };
  const missing = cold.documents.filter(
    (d) => !(d.kind === 'Deployment' && d.metadata.name === 'game-web'),
  );
  const duplicate = [
    ...cold.documents,
    clone(deployment(cold.documents, 'game-api')),
  ];

  for (const [label, documents] of [
    ['replicas above zero', ordinary.documents],
    ['reserved env present', enabledEnv],
    ['template annotation present', annotated],
    ['metadata annotation present', metaAnnotated],
    ['missing role', missing],
    ['duplicate role', duplicate],
  ]) {
    const calls = [];
    const run = (cmd, args) => {
      calls.push([cmd, ...(args ?? [])].join(' '));
      return {
        status: 0,
        stdout: 'v3.22.1+gabc\n',
        stderr: '',
        error: undefined,
        signal: null,
      };
    };
    const result = await applyOwnedSlotWorkloads(
      { record, documents, d08ColdZero: true },
      { run, helmRun: run, skipRenderCheck: true },
    );
    assert.equal(result.ok, false, label);
    assert.equal(result.refusals[0].id, 'd08-cold', label);
    assert.equal(result.workloadsTouched, false, label);
    assert.equal(
      calls.some((c) => c.startsWith('kubectl')),
      false,
      `${label}: no kubectl`,
    );
  }

  // A valid cold projection passes the assertion and proceeds to the normal
  // (here failing) inventory read; no create/apply is issued.
  const calls = [];
  const run = (cmd, args) => {
    const line = [cmd, ...(args ?? [])].join(' ');
    calls.push(line);
    if (line.includes('helm version'))
      return {
        status: 0,
        stdout: 'v3.22.1+gabc\n',
        stderr: '',
        error: undefined,
        signal: null,
      };
    return {
      status: 1,
      stdout: '',
      stderr: 'stop',
      error: undefined,
      signal: null,
    };
  };
  const ok = await applyOwnedSlotWorkloads(
    { record, documents: cold.documents, d08ColdZero: true },
    { run, helmRun: run, skipRenderCheck: true },
  );
  assert.equal(ok.refusals[0].id, 'workload-inventory');
  assert.equal(
    calls.some((c) => / (create|apply) /.test(c)),
    false,
  );

  // Without the cold flag the ordinary graph is not subject to the assertion.
  const plain = await applyOwnedSlotWorkloads(
    { record, documents: ordinary.documents },
    { run, helmRun: run, skipRenderCheck: true },
  );
  assert.equal(plain.refusals[0].id, 'workload-inventory');
});

test('reconcileDevSlot plumbs d08ColdZero to project only when explicitly selected', async () => {
  const owner = {
    slotId: SLOT,
    cluster: 'kind-offscreen-dev',
    namespace: NAMESPACE,
    ports: { game: GAME_PORT, control: 3101, tilt: TILT_PORT, spare: 3102 },
  };
  async function observe(extra) {
    const seen = [];
    const deps = {
      allocate: () => owner,
      probeCluster: async () => ({
        ok: true,
        cluster: 'kind-offscreen-dev',
        memoryMiB: 4096,
      }),
      ensureSql: async () => ({ ok: true, retained: [] }),
      ensureMigration: async () => ({
        ok: true,
        slotId: SLOT,
        appliedMigrations: 1,
        expectedMigrations: 1,
      }),
      ensureS3: async () => ({ ok: true, retained: [] }),
      ensureTemporal: async () => ({ ok: true, namespace: NAMESPACE, id: 't' }),
      project: async (...args) => {
        seen.push(args);
        return { ok: false };
      },
    };
    const result = await reconcileDevSlot(
      { owner, worktree: CHECKOUT, ...extra },
      deps,
    );
    return { seen, result };
  }
  const plain = await observe({});
  if (plain.seen.length === 1) {
    assert.equal(
      plain.seen[0].length,
      2,
      'ordinary call keeps the two-argument shape',
    );
    const cold = await observe({ d08ColdZero: true });
    assert.deepEqual(cold.seen[0][2], { d08ColdZero: true });
    const falsy = await observe({ d08ColdZero: 1 });
    assert.equal(
      falsy.seen[0].length,
      2,
      'only literal true selects the cold graph',
    );
  } else {
    // The minimal dependency bag stopped before project; surface that, not skip.
    assert.fail(
      `reconcile did not reach project: ${JSON.stringify(plain.result)}`,
    );
  }
  assert.equal(typeof projectDevSlot, 'function');
});

// ---------------------------------------------------------------------------
// Frozen S3b admission through injected io only (no registry, kubectl, process).

const nsLabels = renderDevSlotAppGraph(SLOT, input).documents.find(
  (d) => d.kind === 'Namespace',
).metadata.labels;

function handoffRecord(over = {}) {
  return {
    version: 1,
    launchId: LAUNCH,
    slotId: SLOT,
    namespace: NAMESPACE,
    namespaceUid: NS_UID,
    checkoutPath: CHECKOUT,
    gamePort: GAME_PORT,
    tiltPort: TILT_PORT,
    alphaAccountId: ALPHA,
    betaAccountId: BETA,
    ...over,
  };
}

const sha = (h) =>
  createHash('sha256').update(encodeD08Handoff(h)).digest('hex');

function rig({
  pending = false,
  phase = 'active',
  fixtureOver = {},
  sessionOver = {},
} = {}) {
  const owner = {
    slotId: SLOT,
    worktreePath: CHECKOUT,
    cluster: 'kind-offscreen-dev',
    namespace: NAMESPACE,
    ports: { game: GAME_PORT, control: 3101, tilt: TILT_PORT, spare: 3102 },
    processIdentity: null,
    resourceUids: { namespace: NS_UID },
    lease: null,
  };
  const handoff = handoffRecord();
  const session = {
    slotId: SLOT,
    namespace: NAMESPACE,
    checkoutPath: CHECKOUT,
    gamePort: GAME_PORT,
    tiltPort: TILT_PORT,
    pid: 40,
    processStartTicks: '100',
    startedAt: '2026-11-29T00:00:00.000Z',
    parked: false,
    released: false,
    d08Fixture: {
      version: 1,
      launchId: LAUNCH,
      namespaceUid: NS_UID,
      handoffSha256: sha(handoff),
      phase,
      roles: {
        api: { uid: API_UID, generation: 1 },
        web: { uid: WEB_UID, generation: 1 },
      },
      ...fixtureOver,
    },
    ...sessionOver,
  };
  if (pending) {
    session.pid = null;
    session.processStartTicks = null;
    session.pendingSpawn = {
      format: 1,
      attemptId: LAUNCH,
      kind: 'tilt',
      scope: {
        slotId: SLOT,
        namespace: NAMESPACE,
        cluster: 'kind-offscreen-dev',
        checkoutPath: CHECKOUT,
        gamePort: GAME_PORT,
        tiltPort: TILT_PORT,
      },
      startedAt: session.startedAt,
      prior: 'existing',
      child: null,
    };
  }
  return { owner, handoff, session };
}

function ioFor(r, over = {}) {
  const counts = { session: 0, handoff: 0, wait: 0, observe: 0 };
  let clock = 0;
  const io = {
    registryRoot: '/injected/registry',
    readOwner: () => r.owner,
    readSession: () => {
      counts.session += 1;
      return { state: 'present', session: r.session };
    },
    readNamespace: () => ({
      name: NAMESPACE,
      uid: NS_UID,
      labels: nsLabels,
      deleting: false,
    }),
    readHandoff: () => {
      counts.handoff += 1;
      return r.handoff;
    },
    observeProcess: () => {
      counts.observe += 1;
      return { state: 'owned' };
    },
    cwd: () => `${CHECKOUT}/sub`,
    now: () => clock,
    wait: (ms) => {
      counts.wait += 1;
      clock += ms;
    },
    ...over,
  };
  return { io, counts };
}

const tiltEnv = (extra = {}) => ({
  OFFSCREEN_DEV_SLOT: SLOT,
  OFFSCREEN_DEV_NAMESPACE: NAMESPACE,
  OFFSCREEN_DEV_GAME_PORT: String(GAME_PORT),
  ...extra,
});

const missingSession = { readSession: () => ({ state: 'missing' }) };

test('no launch marker keeps the ordinary Tilt graph identical, with no retained D08 state', () => {
  const r = rig();
  const { io } = ioFor(r, missingSession);
  const ordinary = renderDevSlotAppGraph(SLOT, input).documents.filter(
    (d) => d.kind === 'Deployment',
  );
  assert.deepEqual(renderTiltDeploymentDocuments(tiltEnv(), io), ordinary);
  // A retained disabled marker is inert; a retained pending/active one refuses.
  for (const phase of ['pending', 'active', 'park-incomplete']) {
    const retained = rig({ phase });
    const { io: retainedIo } = ioFor(retained);
    refuses(() => renderTiltDeploymentDocuments(tiltEnv(), retainedIo));
  }
  const disabled = rig({ phase: 'disabled' });
  assert.deepEqual(
    renderTiltDeploymentDocuments(tiltEnv(), ioFor(disabled).io),
    ordinary,
  );
});

test('ambient reserved variables alone refuse and never enable', () => {
  const r = rig();
  for (const name of RESERVED) {
    const { io } = ioFor(r, missingSession);
    refuses(() =>
      renderTiltDeploymentDocuments(tiltEnv({ [name]: '{"x":1}' }), io),
    );
  }
  // Ambient values do not substitute for a launch marker, nor ride along with one.
  const { io } = ioFor(r);
  refuses(() =>
    renderTiltDeploymentDocuments(
      tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH, [D08_API_ENV]: 'x' }),
      io,
    ),
  );
});

test('verified same-launch marker renders exactly the enabled delta', () => {
  const r = rig();
  const { io, counts } = ioFor(r);
  const out = renderTiltDeploymentDocuments(
    tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH }),
    io,
  );
  const ordinary = renderDevSlotAppGraph(SLOT, input).documents.filter(
    (d) => d.kind === 'Deployment',
  );
  assert.equal(out.length, ordinary.length);
  const api = deployment(out, 'game-api');
  const web = deployment(out, 'game-web');
  assert.deepEqual(
    envOf(api)
      .slice(-3)
      .map((e) => e.name),
    [D08_API_ENV, D08_NAMESPACE_ENV, D08_PORT_ENV],
  );
  assert.deepEqual(
    envOf(web)
      .slice(-1)
      .map((e) => e.name),
    [D08_WEB_ENV],
  );
  assert.equal(JSON.parse(envOf(api).at(-3).value).alphaAccountId, ALPHA);
  assert.equal(envOf(api).at(-1).value, String(GAME_PORT));
  assert.equal(
    api.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION],
    LAUNCH,
  );
  assert.equal(
    web.spec.template.metadata.annotations[D08_LAUNCH_ANNOTATION],
    LAUNCH,
  );
  assert.equal(JSON.stringify(web).includes(ALPHA), false);
  assert.equal(JSON.stringify(web).includes(BETA), false);
  // Reverting the delta reproduces the ordinary Deployments; others unchanged.
  const reverted = clone(out);
  envOf(deployment(reverted, 'game-api')).splice(-3, 3);
  envOf(deployment(reverted, 'game-web')).splice(-1, 1);
  for (const n of ['game-api', 'game-web']) {
    const meta = deployment(reverted, n).spec.template.metadata;
    delete meta.annotations[D08_LAUNCH_ANNOTATION];
    if (Object.keys(meta.annotations).length === 0) delete meta.annotations;
  }
  assert.deepEqual(reverted, ordinary);
  // Admission rechecked immediately before output: handoff and session reread.
  assert.ok(counts.handoff >= 2);
  assert.ok(counts.session >= 2);
});

test('launch-marker chain refusals: wrong, foreign, drifted or unverifiable state cannot enable', () => {
  const marker = { [D08_LAUNCH_ENV]: LAUNCH };
  const FOREIGN = '55555555-5555-4555-8555-555555555555';
  const base = () => rig();
  const cases = {
    'malformed marker': () => [rig(), { [D08_LAUNCH_ENV]: 'not-a-uuid' }],
    'foreign launch': () => [rig(), { [D08_LAUNCH_ENV]: FOREIGN }],
    'phase disabled': () => [rig({ phase: 'disabled' }), marker],
    'phase park-incomplete': () => [rig({ phase: 'park-incomplete' }), marker],
    'no fixture metadata': () => {
      const r = base();
      delete r.session.d08Fixture;
      return [r, marker];
    },
    'parked session': () => [rig({ sessionOver: { parked: true } }), marker],
    'released session': () => [
      rig({ sessionOver: { released: true } }),
      marker,
    ],
    'hash mismatch': () => [
      rig({ fixtureOver: { handoffSha256: 'a'.repeat(64) } }),
      marker,
    ],
    'namespace uid in session differs': () => [
      rig({ fixtureOver: { namespaceUid: FOREIGN } }),
      marker,
    ],
  };
  for (const [label, build] of Object.entries(cases)) {
    const [r, env] = build();
    const { io } = ioFor(r);
    let caught = null;
    try {
      renderTiltDeploymentDocuments(tiltEnv(env), io);
    } catch (e) {
      caught = e;
    }
    assert.ok(caught, `${label}: must refuse`);
    assert.ok(
      caught.code === 'd08-render' || caught.code === 'corrupt-session',
      `${label}: ${caught.code}`,
    );
    assert.equal(String(caught.message).includes(ALPHA), false, label);
  }

  const io = (over) => ioFor(base(), over).io;
  const run = (over) => () =>
    renderTiltDeploymentDocuments(tiltEnv(marker), io(over));
  refuses(run({ readOwner: () => null }));
  refuses(
    run({ readOwner: () => ({ ...base().owner, worktreePath: '/other' }) }),
  );
  refuses(
    run({
      readOwner: () => ({
        ...base().owner,
        ports: { ...base().owner.ports, game: 9 },
      }),
    }),
  );
  refuses(
    run({
      readOwner: () => {
        throw new Error('boom');
      },
    }),
  );
  refuses(run({ readSession: () => ({ state: 'missing' }) }));
  refuses(run({ readSession: () => ({ state: 'unknown' }) }));
  refuses(run({ readNamespace: () => null }));
  refuses(
    run({
      readNamespace: () => ({
        name: NAMESPACE,
        uid: API_UID,
        labels: nsLabels,
        deleting: false,
      }),
    }),
  );
  refuses(
    run({
      readNamespace: () => ({
        name: NAMESPACE,
        uid: NS_UID,
        labels: {},
        deleting: false,
      }),
    }),
  );
  refuses(
    run({
      readNamespace: () => ({
        name: NAMESPACE,
        uid: NS_UID,
        labels: nsLabels,
        deleting: true,
      }),
    }),
  );
  refuses(run({ observeProcess: () => ({ state: 'gone' }) }));
  refuses(run({ observeProcess: () => null }));
  refuses(run({ cwd: () => '/elsewhere' }));
  refuses(
    run({ readHandoff: () => handoffRecord({ alphaAccountId: 'swapped' }) }),
  );
  refuses(run({ readHandoff: () => handoffRecord({ gamePort: 4000 }) }));
  refuses(
    run({
      readHandoff: () => {
        throw new Error('boom');
      },
    }),
  );
  // Foreign live process: lease identity differs from the published Tilt pair.
  refuses(
    run({
      readOwner: () => ({
        ...base().owner,
        lease: { pid: 41, startTimeJiffies: 100 },
      }),
    }),
  );
  // Release-profile style absence of any marker never reaches the enabled path.
  assert.equal(
    renderTiltDeploymentDocuments(
      tiltEnv(),
      ioFor(base(), missingSession).io,
    ).some((d) => JSON.stringify(d).includes(D08_LAUNCH_ANNOTATION)),
    false,
  );
});

test('drift between first admission and the pre-output recheck refuses', () => {
  const r = rig();
  let reads = 0;
  const { io } = ioFor(r, {
    readSession: () => {
      reads += 1;
      const session = reads <= 1 ? r.session : { ...r.session, pid: 41 };
      return { state: 'present', session };
    },
  });
  refuses(() =>
    renderTiltDeploymentDocuments(tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH }), io),
  );
  assert.ok(reads >= 2);

  const changed = rig();
  let handoffReads = 0;
  const { io: io2 } = ioFor(changed, {
    readHandoff: () => {
      handoffReads += 1;
      return handoffReads === 1
        ? changed.handoff
        : handoffRecord({ betaAccountId: 'rotated' });
    },
  });
  refuses(() =>
    renderTiltDeploymentDocuments(tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH }), io2),
  );
});

test('pending Tilt with unknown child waits at most 5s, then refuses; a learned child enables', () => {
  const marker = tiltEnv({ [D08_LAUNCH_ENV]: LAUNCH });
  const never = rig({ pending: true, phase: 'pending' });
  const { io, counts } = ioFor(never);
  refuses(() => renderTiltDeploymentDocuments(marker, io));
  assert.ok(counts.wait > 0);
  assert.ok(counts.wait <= 5000 / 25 + 1, 'bounded poll');
  assert.equal(counts.observe, 0, 'no process observed for an unknown child');

  const learns = rig({ pending: true, phase: 'pending' });
  let polls = 0;
  const { io: io2 } = ioFor(learns, {
    readSession: () => {
      polls += 1;
      if (polls >= 3)
        learns.session.pendingSpawn.child = {
          pid: 40,
          processStartTicks: '100',
        };
      return { state: 'present', session: learns.session };
    },
  });
  const out = renderTiltDeploymentDocuments(marker, io2);
  assert.equal(
    deployment(out, 'game-api').spec.template.metadata.annotations[
      D08_LAUNCH_ANNOTATION
    ],
    LAUNCH,
  );

  // A pending attempt that is not the launch (forward/foreign attempt) never enables.
  const foreign = rig({ pending: true, phase: 'pending' });
  foreign.session.pendingSpawn.attemptId =
    '66666666-6666-4666-8666-666666666666';
  foreign.session.pendingSpawn.child = { pid: 40, processStartTicks: '100' };
  refuses(() => renderTiltDeploymentDocuments(marker, ioFor(foreign).io));
});
