import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import {
  chmodSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import {
  d08HandoffPath,
  encodeD08Handoff,
  parseD08Selection,
  readD08Handoff,
  readD08SelectionFile,
  scrubD08Env,
  validateD08SessionFixture,
  writeD08Handoff,
} from '../src/domain/d08-fixture.mjs';
import { buildTiltLaunchInput } from '../src/cli/dev-tilt.mjs';
import {
  environmentSessionPath,
  parseDevCliArgs,
  readEnvironmentSessionState,
  resolveDevEnvironmentSelection,
  writeEnvironmentSession,
  writeEnvironmentSessionVerified,
} from '../src/domain/dev-environment-session.mjs';
import { writeRegistry } from '../src/domain/dev-worktree-registry.mjs';

const CHECKOUT = '/canonical/a';
const enc = (s) => new TextEncoder().encode(s);
const sel = (over = {}) =>
  JSON.stringify({
    version: 1,
    slotId: 'dev-1',
    alphaAccountId: 'alpha',
    betaAccountId: 'beta',
    ...over,
  });
const idOf = (id) => (e) => e?.id === id;

const tmps = [];
function tmp(prefix = 'offscreen-d08-') {
  const d = mkdtempSync(join(tmpdir(), prefix));
  tmps.push(d);
  return d;
}
test.after(() => {
  for (const d of tmps) rmSync(d, { recursive: true, force: true });
});

function owner(slot = 'dev-1', checkout = CHECKOUT, lease = null) {
  const n = Number(slot.slice(4));
  return {
    slotId: slot,
    worktreePath: checkout,
    cluster: 'kind-offscreen-dev',
    namespace: `offscreen-${slot}`,
    ports: {
      game: 13000 + n,
      control: 13000 + n,
      tilt: 14000 + n,
      spare: 15000 + n,
    },
    processIdentity: null,
    resourceUids: { namespace: `uid-${slot}` },
    lease,
  };
}

function handoffFor(o, launchId, nsUid) {
  return {
    version: 1,
    launchId,
    slotId: o.slotId,
    namespace: o.namespace,
    namespaceUid: nsUid,
    checkoutPath: o.worktreePath,
    gamePort: o.ports.game,
    tiltPort: o.ports.tilt,
    alphaAccountId: 'alpha-secret-id',
    betaAccountId: 'beta-secret-id',
  };
}

/** Session + owner + written handoff rig. */
function rig(phase = 'active', { pending = false } = {}) {
  const root = tmp();
  const o = owner();
  const launchId = randomUUID();
  const nsUid = randomUUID();
  const written = writeD08Handoff(root, handoffFor(o, launchId, nsUid));
  const session = {
    slotId: o.slotId,
    namespace: o.namespace,
    checkoutPath: o.worktreePath,
    gamePort: o.ports.game,
    tiltPort: o.ports.tilt,
    pid: 40,
    processStartTicks: '100',
    startedAt: '2026-11-29T00:00:00.000Z',
    parked: false,
    released: false,
    d08Fixture: {
      version: 1,
      launchId,
      namespaceUid: nsUid,
      handoffSha256: written.sha256,
      phase,
      roles: {
        api: { uid: randomUUID(), generation: 1 },
        web: { uid: randomUUID(), generation: 1 },
      },
    },
  };
  if (pending) {
    session.pendingSpawn = {
      format: 1,
      attemptId: launchId,
      kind: 'tilt',
      scope: {
        slotId: o.slotId,
        namespace: o.namespace,
        cluster: 'kind-offscreen-dev',
        checkoutPath: o.worktreePath,
        gamePort: o.ports.game,
        tiltPort: o.ports.tilt,
      },
      startedAt: session.startedAt,
      prior: 'existing',
      child: null,
    };
  }
  return {
    root,
    o,
    session,
    launchId,
    nsUid,
    path: written.path,
    sha: written.sha256,
  };
}

// ---------------------------------------------------------------- selection parser

test('selection parser accepts the exact closed shape and returns a frozen copy', () => {
  const out = parseD08Selection(enc(` ${sel()}\n`), 'dev-1');
  assert.deepEqual(out, {
    version: 1,
    slotId: 'dev-1',
    alphaAccountId: 'alpha',
    betaAccountId: 'beta',
  });
  assert.ok(Object.isFrozen(out));
});

test('selection parser refuses wrong slot, version, keys, duplicates, ids and size', () => {
  const bad = {
    'wrong slot': [enc(sel()), 'dev-2'],
    'invalid slot arg': [enc(sel()), 'dev-01'],
    'version 2': [enc(sel({ version: 2 })), 'dev-1'],
    'version string': [enc(sel({ version: '1' })), 'dev-1'],
    'version 1.0': [
      enc(sel().replace('"version":1', '"version":1.0')),
      'dev-1',
    ],
    'extra key': [enc(sel({ extra: 'x' })), 'dev-1'],
    'missing key': [
      enc('{"version":1,"slotId":"dev-1","alphaAccountId":"a"}'),
      'dev-1',
    ],
    'duplicate key': [
      enc(
        '{"version":1,"slotId":"dev-1","alphaAccountId":"a","alphaAccountId":"b","betaAccountId":"c"}',
      ),
      'dev-1',
    ],
    'duplicate version': [
      enc(
        '{"version":1,"version":1,"slotId":"dev-1","alphaAccountId":"a","betaAccountId":"b"}',
      ),
      'dev-1',
    ],
    'same account': [enc(sel({ betaAccountId: 'alpha' })), 'dev-1'],
    'empty id': [enc(sel({ alphaAccountId: '' })), 'dev-1'],
    'non-string id': [enc(sel({ alphaAccountId: 7 })), 'dev-1'],
    'control char id': [enc(sel({ alphaAccountId: 'a\u0001b' })), 'dev-1'],
    'long id': [enc(sel({ alphaAccountId: 'x'.repeat(129) })), 'dev-1'],
    'lone surrogate escape': [enc(sel({ alphaAccountId: '\ud800' })), 'dev-1'],
    'trailing garbage': [enc(`${sel()} x`), 'dev-1'],
    'trailing comma': [enc(sel().replace('}', ',}')), 'dev-1'],
    'array root': [enc('[]'), 'dev-1'],
    empty: [enc(''), 'dev-1'],
    'invalid utf8': [new Uint8Array([0x7b, 0xff, 0x7d]), 'dev-1'],
    oversize: [enc(sel({ alphaAccountId: 'x'.repeat(4100) })), 'dev-1'],
    'non-bytes': ['{}', 'dev-1'],
  };
  for (const [name, [bytes, slot]] of Object.entries(bad)) {
    assert.throws(
      () => parseD08Selection(bytes, slot),
      idOf('d08-fixture-selection'),
      name,
    );
  }
});

test('selection errors never disclose account ids', () => {
  try {
    parseD08Selection(
      enc(sel({ alphaAccountId: 'leaky-alpha', betaAccountId: 'leaky-alpha' })),
      'dev-1',
    );
    assert.fail('must refuse');
  } catch (e) {
    assert.doesNotMatch(e.message, /leaky/);
  }
});

// ---------------------------------------------------------------- selection file

test('selection file: owner-private regular file reads; symlink, mode, dir, relative, oversize, missing refuse', () => {
  const dir = tmp();
  const ok = join(dir, 'sel.json');
  writeFileSync(ok, sel(), { mode: 0o600 });
  assert.equal(readD08SelectionFile(ok, 'dev-1').alphaAccountId, 'alpha');

  const loose = join(dir, 'loose.json');
  writeFileSync(loose, sel(), { mode: 0o600 });
  chmodSync(loose, 0o644);
  assert.throws(
    () => readD08SelectionFile(loose, 'dev-1'),
    idOf('d08-fixture-selection'),
  );

  const link = join(dir, 'link.json');
  symlinkSync(ok, link);
  assert.throws(
    () => readD08SelectionFile(link, 'dev-1'),
    idOf('d08-fixture-selection'),
  );

  // Symlinked parent directory component.
  const realDir = join(dir, 'real');
  mkdirSync(realDir, { mode: 0o700 });
  writeFileSync(join(realDir, 's.json'), sel(), { mode: 0o600 });
  const dirLink = join(dir, 'dirlink');
  symlinkSync(realDir, dirLink);
  assert.throws(
    () => readD08SelectionFile(join(dirLink, 's.json'), 'dev-1'),
    idOf('d08-fixture-selection'),
  );

  assert.throws(
    () => readD08SelectionFile(realDir, 'dev-1'),
    idOf('d08-fixture-selection'),
  );
  assert.throws(
    () => readD08SelectionFile('rel.json', 'dev-1'),
    idOf('d08-fixture-selection'),
  );
  assert.throws(
    () => readD08SelectionFile(join(dir, 'nope.json'), 'dev-1'),
    idOf('d08-fixture-selection'),
  );
  assert.throws(
    () => readD08SelectionFile(`${dir}/a/../sel.json`, 'dev-1'),
    idOf('d08-fixture-selection'),
  );

  const big = join(dir, 'big.json');
  writeFileSync(big, 'x'.repeat(4097), { mode: 0o600 });
  assert.throws(
    () => readD08SelectionFile(big, 'dev-1'),
    idOf('d08-fixture-selection'),
  );

  assert.throws(
    () => readD08SelectionFile(ok, 'dev-2'),
    idOf('d08-fixture-selection'),
  );
});

test('scrubD08Env removes reserved names and leaves others; ambient never activates', () => {
  const env = {
    OFFSCREEN_D08_API_FIXTURE: 'x',
    OFFSCREEN_D08_WEB_FIXTURE: 'x',
    OFFSCREEN_D08_API_NAMESPACE: 'x',
    OFFSCREEN_D08_API_GAME_PORT: '1',
    OFFSCREEN_DEV_D08_LAUNCH_ID: 'x',
    KEEP: 'y',
  };
  assert.deepEqual(scrubD08Env(env), { KEEP: 'y' });
  assert.equal(env.KEEP, 'y');
  assert.equal(Object.keys(env).length, 6, 'input not mutated');
});

// ---------------------------------------------------------------- CLI

const argv = (...a) => ['node', 'dev-tilt.mjs', ...a];

test('CLI: --d08-fixture-file parses only for up with --instance and an absolute path', () => {
  const p = '/tmp/sel.json';
  const out = parseDevCliArgs(
    argv('--instance', 'dev-1', '--d08-fixture-file', p),
  );
  assert.equal(out.command, 'up');
  assert.equal(out.instance, 'dev-1');
  assert.equal(out.d08FixtureFile, p);
  assert.equal('agentWorker' in out, false);
  assert.equal('apiFoundation' in out, false);

  const refuse = {
    duplicate: argv(
      '--instance',
      'dev-1',
      '--d08-fixture-file',
      p,
      '--d08-fixture-file',
      p,
    ),
    'no value': argv('--instance', 'dev-1', '--d08-fixture-file'),
    relative: argv('--instance', 'dev-1', '--d08-fixture-file', 'rel.json'),
    'no instance': argv('--d08-fixture-file', p),
    status: argv('status', '--instance', 'dev-1', '--d08-fixture-file', p),
    new: argv('new', '--d08-fixture-file', p),
    attach: argv('attach', '--instance', 'dev-1', '--d08-fixture-file', p),
    'with worker': argv(
      '--instance',
      'dev-1',
      '--agent-worker',
      '--d08-fixture-file',
      p,
    ),
    'with api': argv(
      '--instance',
      'dev-1',
      '--agent-worker',
      '--api-foundation',
      '--d08-fixture-file',
      p,
    ),
  };
  for (const [name, a] of Object.entries(refuse)) {
    assert.throws(
      () => parseDevCliArgs(a),
      (e) => e?.refusal === true,
      name,
    );
  }
});

test('CLI: ordinary selections carry no d08 key (old semantics preserved)', () => {
  const up = parseDevCliArgs(argv('--instance', 'dev-1'));
  assert.deepEqual(up, { command: 'up', instance: 'dev-1' });
  assert.equal('d08FixtureFile' in parseDevCliArgs(argv('status')), false);
});

function withRegistry(fn, { v2 = true } = {}) {
  const root = tmp('offscreen-d08-reg-');
  if (v2) {
    writeRegistry(root, {
      version: 2,
      nextSequence: 3,
      environmentsById: {
        'dev-1': owner('dev-1', '/canonical/a'),
        'dev-2': owner('dev-2', '/canonical/b'),
      },
      defaultEnvironmentByCheckout: {
        '/canonical/a': 'dev-1',
        '/canonical/b': 'dev-2',
      },
    });
  } else {
    writeRegistry(root, {
      version: 1,
      nextSequence: 5,
      ownersByWorktree: { '/canonical/a': owner('dev-1', '/canonical/a') },
    });
  }
  return fn(root);
}

test('selection route: attached v2 up reads the file; wrong command, v1, slot, foreign, file refusals leave registry bytes unchanged', () => {
  const dir = tmp();
  const file = join(dir, 'sel.json');
  writeFileSync(file, sel(), { mode: 0o600 });
  const base = {
    command: 'up',
    instance: 'dev-1',
    worktree: '/canonical/a',
    d08FixtureFile: file,
  };
  withRegistry((root) => {
    const before = readFileSync(join(root, 'owners.json'), 'utf8');
    const out = resolveDevEnvironmentSelection({ ...base, registryRoot: root });
    assert.equal(out.record.slotId, 'dev-1');
    assert.equal(out.d08Fixture.betaAccountId, 'beta');

    for (const command of ['status', 'stop', 'new', 'attach']) {
      assert.throws(
        () =>
          resolveDevEnvironmentSelection({
            ...base,
            command,
            registryRoot: root,
          }),
        (e) => e?.refusal === true,
        command,
      );
    }
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          ...base,
          instance: null,
          registryRoot: root,
        }),
      idOf('d08-fixture-command'),
    );
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          ...base,
          agentWorker: { enabled: true, replicas: 1, memoryProfile: 'lean' },
          registryRoot: root,
        }),
      idOf('d08-fixture-command'),
    );
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          ...base,
          apiFoundation: { enabled: true, replicas: 1 },
          registryRoot: root,
        }),
      idOf('d08-fixture-command'),
    );
    // Selection names dev-1 but the explicit slot is a foreign checkout's.
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          ...base,
          instance: 'dev-2',
          registryRoot: root,
        }),
      (e) => e?.refusal === true,
    );
    // Selection slot mismatch.
    const other = join(dir, 'other.json');
    writeFileSync(other, sel({ slotId: 'dev-2' }), { mode: 0o600 });
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          ...base,
          d08FixtureFile: other,
          registryRoot: root,
        }),
      idOf('d08-fixture-selection'),
    );
    const linked = join(dir, 'linked.json');
    symlinkSync(file, linked);
    assert.throws(
      () =>
        resolveDevEnvironmentSelection({
          ...base,
          d08FixtureFile: linked,
          registryRoot: root,
        }),
      idOf('d08-fixture-selection'),
    );
    assert.equal(readFileSync(join(root, 'owners.json'), 'utf8'), before);
  });
  withRegistry(
    (root) => {
      const before = readFileSync(join(root, 'owners.json'), 'utf8');
      assert.throws(
        () => resolveDevEnvironmentSelection({ ...base, registryRoot: root }),
        idOf('d08-fixture-registry-version'),
      );
      assert.equal(readFileSync(join(root, 'owners.json'), 'utf8'), before);
    },
    { v2: false },
  );
});

test('ordinary resolve has no d08Fixture; buildTiltLaunchInput carries it only when selected', () => {
  withRegistry((root) => {
    const out = resolveDevEnvironmentSelection({
      command: 'up',
      instance: 'dev-1',
      worktree: '/canonical/a',
      registryRoot: root,
    });
    assert.equal('d08Fixture' in out, false);
    const base = { worktree: '/canonical/a', registryRoot: root };
    const plain = buildTiltLaunchInput(out, base);
    assert.equal('d08FixtureSelection' in plain, false);
    const chosen = {
      version: 1,
      slotId: 'dev-1',
      alphaAccountId: 'a',
      betaAccountId: 'b',
    };
    assert.deepEqual(
      buildTiltLaunchInput({ ...out, d08Fixture: chosen }, base)
        .d08FixtureSelection,
      chosen,
    );
  });
});

// ---------------------------------------------------------------- session codec

test('session codec: absent d08Fixture is null; ordinary sessions unchanged', () => {
  const r = rig('active');
  const { d08Fixture, ...plain } = r.session;
  assert.equal(validateD08SessionFixture(plain, r.o), null);
  const sessions = tmp();
  writeEnvironmentSession(sessions, plain);
  const state = readEnvironmentSessionState(sessions, 'dev-1');
  assert.equal(state.state, 'present');
  assert.equal('d08Fixture' in state.session, false);
  assert.equal(writeEnvironmentSessionVerified(sessions, plain).ok, true);
});

test('session codec: accepts active, disabled, park-incomplete and pending shapes; returns frozen copy', () => {
  for (const phase of ['active', 'disabled', 'park-incomplete']) {
    const r = rig(phase);
    const out = validateD08SessionFixture(r.session, r.o);
    assert.equal(out.phase, phase);
    assert.ok(Object.isFrozen(out) && Object.isFrozen(out.roles.api));
  }
  const p = rig('pending', { pending: true });
  assert.equal(validateD08SessionFixture(p.session, p.o).phase, 'pending');
  // Park-incomplete / disabled need no live Tilt identity.
  const r = rig('park-incomplete');
  const parked = {
    ...r.session,
    pid: null,
    processStartTicks: null,
    parked: true,
    released: true,
  };
  assert.equal(validateD08SessionFixture(parked, r.o).phase, 'park-incomplete');
});

test('session codec: closed shape, scope, phase and identity violations refuse as corrupt-session', () => {
  const r = rig('active');
  const f = r.session.d08Fixture;
  const mut = (over) => ({ ...r.session, d08Fixture: { ...f, ...over } });
  const cases = {
    'not object': { ...r.session, d08Fixture: 'x' },
    array: { ...r.session, d08Fixture: [] },
    null: { ...r.session, d08Fixture: null },
    'extra key': mut({ extra: 1 }),
    'version 2': mut({ version: 2 }),
    'bad launch': mut({ launchId: 'nope' }),
    'uppercase launch': mut({ launchId: f.launchId.toUpperCase() }),
    'bad ns uid': mut({ namespaceUid: 'x' }),
    'short hash': mut({ handoffSha256: 'ab' }),
    'upper hash': mut({ handoffSha256: f.handoffSha256.toUpperCase() }),
    'unknown phase': mut({ phase: 'enabled' }),
    'roles extra': mut({ roles: { ...f.roles, db: f.roles.api } }),
    'roles missing': mut({ roles: { api: f.roles.api } }),
    'role extra key': mut({
      roles: { ...f.roles, api: { ...f.roles.api, x: 1 } },
    }),
    'role bad uid': mut({
      roles: { ...f.roles, api: { uid: 'x', generation: 1 } },
    }),
    'generation 0': mut({
      roles: { ...f.roles, api: { uid: f.roles.api.uid, generation: 0 } },
    }),
    'generation float': mut({
      roles: { ...f.roles, api: { uid: f.roles.api.uid, generation: 1.5 } },
    }),
    'same role uid': mut({
      roles: { api: f.roles.api, web: { uid: f.roles.api.uid, generation: 1 } },
    }),
    'active without process': {
      ...r.session,
      pid: null,
      processStartTicks: null,
    },
    'bad namespace': { ...r.session, namespace: 'offscreen-dev-9' },
    'relative checkout': { ...r.session, checkoutPath: 'rel' },
    'bad port': { ...r.session, gamePort: 0 },
  };
  for (const [name, s] of Object.entries(cases)) {
    assert.throws(
      () => validateD08SessionFixture(s, r.o),
      idOf('corrupt-session'),
      name,
    );
  }
  assert.throws(() => validateD08SessionFixture(null), idOf('corrupt-session'));
  // Owner scope mismatches.
  assert.throws(
    () => validateD08SessionFixture(r.session, owner('dev-2', CHECKOUT)),
    idOf('corrupt-session'),
  );
  assert.throws(
    () => validateD08SessionFixture(r.session, owner('dev-1', '/canonical/z')),
    idOf('corrupt-session'),
  );
  assert.throws(
    () =>
      validateD08SessionFixture(r.session, {
        ...r.o,
        ports: { ...r.o.ports, tilt: 1 },
      }),
    idOf('corrupt-session'),
  );
  assert.throws(
    () =>
      validateD08SessionFixture(r.session, { ...r.o, cluster: 'kind-other' }),
    idOf('corrupt-session'),
  );
});

test('session codec: pending needs the exact Tilt attempt; unpublished pending without identity, wrong attempt and parked pending refuse', () => {
  const p = rig('pending', { pending: true });
  const noPid = { ...p.session, pid: null, processStartTicks: null };
  assert.equal(
    validateD08SessionFixture(noPid, p.o).phase,
    'pending',
    'exact attempt, unpublished child',
  );
  assert.throws(
    () =>
      validateD08SessionFixture(
        {
          ...p.session,
          pendingSpawn: { ...p.session.pendingSpawn, attemptId: randomUUID() },
        },
        p.o,
      ),
    idOf('corrupt-session'),
  );
  const bare = rig('pending');
  assert.throws(
    () =>
      validateD08SessionFixture(
        { ...bare.session, pid: null, processStartTicks: null },
        bare.o,
      ),
    idOf('corrupt-session'),
  );
  assert.throws(
    () => validateD08SessionFixture({ ...bare.session, parked: true }, bare.o),
    idOf('corrupt-session'),
  );
});

test('old session codec unchanged: ordinary corrupt shapes still corrupt, d08 corruption is corrupt, missing stays missing', () => {
  const sessions = tmp();
  assert.deepEqual(readEnvironmentSessionState(sessions, 'dev-1'), {
    state: 'missing',
  });
  const r = rig('active');
  writeEnvironmentSession(sessions, r.session);
  assert.equal(readEnvironmentSessionState(sessions, 'dev-1').state, 'present');
  const file = environmentSessionPath(sessions, 'dev-1');
  writeFileSync(
    file,
    JSON.stringify({
      ...r.session,
      d08Fixture: { ...r.session.d08Fixture, phase: 'bogus' },
    }),
  );
  assert.equal(readEnvironmentSessionState(sessions, 'dev-1').state, 'corrupt');
  writeFileSync(
    file,
    JSON.stringify({
      ...r.session,
      d08Fixture: { ...r.session.d08Fixture, extra: 1 },
    }),
  );
  assert.equal(readEnvironmentSessionState(sessions, 'dev-1').state, 'corrupt');
  writeFileSync(file, '{broken');
  assert.equal(readEnvironmentSessionState(sessions, 'dev-1').state, 'corrupt');
  // Writing a corrupt fixture is refused before any byte lands.
  const clean = tmp();
  assert.throws(
    () =>
      writeEnvironmentSession(clean, {
        ...r.session,
        d08Fixture: { ...r.session.d08Fixture, phase: 'bogus' },
      }),
    idOf('corrupt-session'),
  );
  assert.equal(
    existsSync(environmentSessionPath(clean, 'dev-1')),
    false,
    'no partial record',
  );
});

test('verified write never drops or re-identifies unresolved fixture metadata; disabled may be dropped', () => {
  for (const phase of ['pending', 'active', 'park-incomplete']) {
    const sessions = tmp();
    const r = rig(phase, { pending: phase === 'pending' });
    writeEnvironmentSession(sessions, r.session);
    const before = readFileSync(
      environmentSessionPath(sessions, 'dev-1'),
      'utf8',
    );
    const { d08Fixture, ...dropped } = r.session;
    const replace = { replacePendingAttemptId: r.launchId };
    assert.deepEqual(
      writeEnvironmentSessionVerified(sessions, dropped, replace),
      {
        ok: false,
        reason: 'd08-fixture-dropped',
      },
      `${phase} drop`,
    );
    assert.deepEqual(
      writeEnvironmentSessionVerified(
        sessions,
        { ...r.session, d08Fixture: { ...d08Fixture, launchId: randomUUID() } },
        replace,
      ),
      { ok: false, reason: 'd08-fixture-dropped' },
      `${phase} re-identify`,
    );
    assert.equal(
      readFileSync(environmentSessionPath(sessions, 'dev-1'), 'utf8'),
      before,
      `${phase} bytes kept`,
    );
  }
  // Same launch id with a legal update passes; disabled may later be dropped.
  const sessions = tmp();
  const r = rig('active');
  writeEnvironmentSession(sessions, r.session);
  const disabled = {
    ...r.session,
    d08Fixture: { ...r.session.d08Fixture, phase: 'disabled' },
  };
  assert.equal(writeEnvironmentSessionVerified(sessions, disabled).ok, true);
  const { d08Fixture, ...dropped } = r.session;
  assert.equal(writeEnvironmentSessionVerified(sessions, dropped).ok, true);
});

// ---------------------------------------------------------------- handoff

test('handoff encoding is compact ordered UTF-8 JSON with exact hash and bounded fields', () => {
  const o = owner();
  const h = handoffFor(o, randomUUID(), randomUUID());
  const shuffled = Object.fromEntries(Object.entries(h).reverse());
  const bytes = encodeD08Handoff(shuffled);
  assert.equal(bytes.toString('utf8'), JSON.stringify(h));
  assert.deepEqual(Object.keys(JSON.parse(bytes)), Object.keys(h));
  assert.equal(bytes.at(-1), 0x7d, 'no trailing newline');

  const bad = {
    'extra key': { ...h, x: 1 },
    'missing key': (({ betaAccountId, ...r }) => r)(h),
    version: { ...h, version: 2 },
    'bad launch': { ...h, launchId: 'x' },
    'bad slot': { ...h, slotId: 'dev-0' },
    'namespace mismatch': { ...h, namespace: 'offscreen-dev-2' },
    'relative checkout': { ...h, checkoutPath: 'rel' },
    'unnormalized checkout': { ...h, checkoutPath: '/a/../b' },
    'bad port': { ...h, tiltPort: 70000 },
    'same accounts': { ...h, betaAccountId: h.alphaAccountId },
    oversize: { ...h, alphaAccountId: 'x'.repeat(129) },
  };
  for (const [name, v] of Object.entries(bad)) {
    assert.throws(() => encodeD08Handoff(v), idOf('d08-handoff'), name);
  }
  assert.throws(() => encodeD08Handoff(null), idOf('d08-handoff'));
});

test('handoff path derivation is exactly sessionRoot/<slot>/d08-<launch>.json and refuses bad inputs', () => {
  const id = randomUUID();
  assert.equal(d08HandoffPath('/s', 'dev-1', id), `/s/dev-1/d08-${id}.json`);
  assert.throws(() => d08HandoffPath('rel', 'dev-1', id), idOf('d08-handoff'));
  assert.throws(() => d08HandoffPath('/s', 'dev-x', id), idOf('d08-handoff'));
  assert.throws(
    () => d08HandoffPath('/s', 'dev-1', '../x'),
    idOf('d08-handoff'),
  );
});

test('handoff write: owner-private 0600 file, exact bytes, hash, idempotent rewrite, no temp left, dir 0700', () => {
  const root = tmp();
  const o = owner();
  const h = handoffFor(o, randomUUID(), randomUUID());
  const w = writeD08Handoff(root, h);
  const bytes = encodeD08Handoff(h);
  assert.equal(w.path, d08HandoffPath(root, 'dev-1', h.launchId));
  assert.equal(readFileSync(w.path).equals(bytes), true);
  assert.equal(w.sha256, createHash('sha256').update(bytes).digest('hex'));
  assert.equal(statSync(w.path).mode & 0o777, 0o600);
  assert.equal(statSync(join(root, 'dev-1')).mode & 0o777, 0o700);
  assert.deepEqual(
    writeD08Handoff(root, h),
    w,
    'identical rewrite is idempotent',
  );
  assert.deepEqual(readdirSync(join(root, 'dev-1')), [
    `d08-${h.launchId}.json`,
  ]);
});

test('handoff write refuses to overwrite a different authoritative record and keeps it and leaves no temp', () => {
  const root = tmp();
  const o = owner();
  const h = handoffFor(o, randomUUID(), randomUUID());
  const w = writeD08Handoff(root, h);
  const keep = readFileSync(w.path);
  assert.throws(
    () => writeD08Handoff(root, { ...h, alphaAccountId: 'different-alpha' }),
    idOf('d08-handoff'),
  );
  assert.equal(readFileSync(w.path).equals(keep), true);
  assert.deepEqual(
    readdirSync(join(root, 'dev-1')),
    [`d08-${h.launchId}.json`],
    'no temp residue',
  );
});

test('handoff write refuses symlinked, loose, foreign-type and unwritable slot directories without partial record', () => {
  const o = owner();
  const h = () => handoffFor(o, randomUUID(), randomUUID());

  const linkRoot = tmp();
  const elsewhere = tmp();
  symlinkSync(elsewhere, join(linkRoot, 'dev-1'));
  assert.throws(() => writeD08Handoff(linkRoot, h()), idOf('d08-handoff'));
  assert.deepEqual(
    readdirSync(elsewhere),
    [],
    'nothing written through the symlink',
  );

  const looseRoot = tmp();
  mkdirSync(join(looseRoot, 'dev-1'), { mode: 0o700 });
  chmodSync(join(looseRoot, 'dev-1'), 0o755);
  assert.throws(() => writeD08Handoff(looseRoot, h()), idOf('d08-handoff'));
  assert.deepEqual(readdirSync(join(looseRoot, 'dev-1')), []);

  const fileRoot = tmp();
  writeFileSync(join(fileRoot, 'dev-1'), 'x');
  assert.throws(() => writeD08Handoff(fileRoot, h()), idOf('d08-handoff'));

  // A symlink planted at the target path is not authority and is not followed.
  const planted = tmp();
  const hh = h();
  mkdirSync(join(planted, 'dev-1'), { mode: 0o700 });
  const target = join(elsewhere, 'victim');
  writeFileSync(target, 'victim');
  symlinkSync(target, d08HandoffPath(planted, 'dev-1', hh.launchId));
  assert.throws(() => writeD08Handoff(planted, hh), idOf('d08-handoff'));
  assert.equal(readFileSync(target, 'utf8'), 'victim');

  assert.throws(() => writeD08Handoff('relative', h()), idOf('d08-handoff'));
});

test('handoff read: exact verified read for active and pending; returns frozen parsed handoff', () => {
  for (const [phase, pending] of [
    ['active', false],
    ['pending', true],
  ]) {
    const r = rig(phase, { pending });
    const out = readD08Handoff(r.root, r.session, r.o, r.nsUid);
    assert.equal(out.launchId, r.launchId);
    assert.equal(out.alphaAccountId, 'alpha-secret-id');
    assert.ok(Object.isFrozen(out));
  }
  // Matching lease identity passes.
  const r = rig('active');
  const leased = {
    ...r.o,
    lease: { pid: 40, startTimeJiffies: '100', acquiredAt: 't' },
  };
  assert.equal(
    readD08Handoff(r.root, r.session, leased, r.nsUid).launchId,
    r.launchId,
  );
});

test('handoff read refuses every wrong owner, phase, hash, path, namespace and lease; refusals never leak ids', () => {
  const r = rig('active');
  const leakFree = (fn, name) =>
    assert.throws(
      fn,
      (e) =>
        e?.id === 'd08-handoff' && !/alpha-secret|beta-secret/.test(e.message),
      name,
    );
  const read =
    (over = {}, owner = r.o, ns = r.nsUid) =>
    () =>
      readD08Handoff(r.root, { ...r.session, ...over }, owner, ns);

  leakFree(() => readD08Handoff(r.root, r.session, null, r.nsUid), 'no owner');
  leakFree(() => readD08Handoff(r.root, null, r.o, r.nsUid), 'no session');
  leakFree(read({}, r.o, randomUUID()), 'namespace uid drift');
  leakFree(read({}, r.o, 'not-a-uuid'), 'invalid namespace uid');
  leakFree(read({}, owner('dev-2', CHECKOUT)), 'foreign slot');
  leakFree(read({}, owner('dev-1', '/canonical/z')), 'foreign checkout');
  leakFree(
    read({}, { ...r.o, ports: { ...r.o.ports, game: 1 } }),
    'port drift',
  );
  leakFree(
    read(
      {},
      { ...r.o, lease: { pid: 99, startTimeJiffies: '100', acquiredAt: 't' } },
    ),
    'lease pid mismatch',
  );
  leakFree(
    read(
      {},
      { ...r.o, lease: { pid: 40, startTimeJiffies: '999', acquiredAt: 't' } },
    ),
    'lease ticks mismatch',
  );
  for (const phase of ['disabled', 'park-incomplete']) {
    leakFree(
      read({ d08Fixture: { ...r.session.d08Fixture, phase } }),
      `${phase} never reads`,
    );
  }
  leakFree(
    read({
      d08Fixture: { ...r.session.d08Fixture, handoffSha256: '0'.repeat(64) },
    }),
    'wrong hash',
  );
  leakFree(
    read({ d08Fixture: { ...r.session.d08Fixture, launchId: randomUUID() } }),
    'launch without file',
  );
  leakFree(
    read({ d08Fixture: { ...r.session.d08Fixture, junk: 1 } }),
    'corrupt metadata',
  );
  const { d08Fixture, ...plain } = r.session;
  leakFree(
    () => readD08Handoff(r.root, plain, r.o, r.nsUid),
    'no fixture metadata',
  );
});

test('lost, orphaned, tampered, loose, symlinked or oversize handoffs refuse; orphan alone never authorizes', () => {
  const r = rig('active');
  const read = () => readD08Handoff(r.root, r.session, r.o, r.nsUid);
  assert.equal(read().launchId, r.launchId);

  // Tampered bytes (hash mismatch), then restore.
  const good = readFileSync(r.path);
  writeFileSync(r.path, Buffer.concat([good, Buffer.from(' ')]), {
    mode: 0o600,
  });
  assert.throws(read, idOf('d08-handoff'));
  // Non-canonical but matching-hash bytes still refuse (re-encode must equal bytes).
  const pretty = Buffer.from(JSON.stringify(JSON.parse(good), null, 1));
  writeFileSync(r.path, pretty, { mode: 0o600 });
  const prettySession = {
    ...r.session,
    d08Fixture: {
      ...r.session.d08Fixture,
      handoffSha256: createHash('sha256').update(pretty).digest('hex'),
    },
  };
  assert.throws(
    () => readD08Handoff(r.root, prettySession, r.o, r.nsUid),
    idOf('d08-handoff'),
  );
  writeFileSync(r.path, good, { mode: 0o600 });
  assert.equal(read().launchId, r.launchId);

  chmodSync(r.path, 0o644);
  assert.throws(read, idOf('d08-handoff'), 'group/other readable');
  chmodSync(r.path, 0o600);

  // Symlinked file at derived path.
  const side = join(r.root, 'dev-1', 'side.json');
  writeFileSync(side, good, { mode: 0o600 });
  rmSync(r.path);
  symlinkSync(side, r.path);
  assert.throws(read, idOf('d08-handoff'));
  rmSync(r.path);
  assert.throws(read, idOf('d08-handoff'), 'lost handoff');

  // Oversize file at the derived path.
  writeFileSync(r.path, 'x'.repeat(5000), { mode: 0o600 });
  assert.throws(read, idOf('d08-handoff'));
  rmSync(r.path);

  // Orphan: a valid handoff for another launch exists, no session names it.
  const orphan = writeD08Handoff(
    r.root,
    handoffFor(r.o, randomUUID(), r.nsUid),
  );
  assert.equal(existsSync(orphan.path), true);
  assert.throws(
    read,
    idOf('d08-handoff'),
    'orphan file does not authorize the session launch',
  );
  const noMeta = (({ d08Fixture, ...rest }) => rest)(r.session);
  assert.throws(
    () => readD08Handoff(r.root, noMeta, r.o, r.nsUid),
    idOf('d08-handoff'),
  );
});

test('handoff read refuses a handoff whose content disagrees with the session scope even when hash is bound', () => {
  const r = rig('active');
  const other = handoffFor(r.o, r.launchId, r.nsUid);
  other.gamePort = r.o.ports.game + 1;
  const bytes = encodeD08Handoff(other);
  writeFileSync(r.path, bytes, { mode: 0o600 });
  const session = {
    ...r.session,
    d08Fixture: {
      ...r.session.d08Fixture,
      handoffSha256: createHash('sha256').update(bytes).digest('hex'),
    },
  };
  assert.throws(
    () => readD08Handoff(r.root, session, r.o, r.nsUid),
    idOf('d08-handoff'),
  );
  // Different namespace UID inside the file while hash is bound.
  const other2 = handoffFor(r.o, r.launchId, randomUUID());
  const bytes2 = encodeD08Handoff(other2);
  writeFileSync(r.path, bytes2, { mode: 0o600 });
  const session2 = {
    ...r.session,
    d08Fixture: {
      ...r.session.d08Fixture,
      handoffSha256: createHash('sha256').update(bytes2).digest('hex'),
    },
  };
  assert.throws(
    () => readD08Handoff(r.root, session2, r.o, r.nsUid),
    idOf('d08-handoff'),
  );
});

test('status-shaped errors and metadata carry no account ids or handoff secrets', () => {
  const r = rig('active');
  const meta = JSON.stringify(validateD08SessionFixture(r.session, r.o));
  assert.doesNotMatch(meta, /alpha-secret|beta-secret/);
  assert.equal(readdirSync(join(r.root, 'dev-1')).length, 1);
});
