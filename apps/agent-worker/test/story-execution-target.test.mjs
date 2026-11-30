// Offline proof for the D06 E1 qualification target admission (14 T01). Every process, /proc, kubectl and database
// seam is an in-memory fake or a temp directory; nothing here touches a database, Kubernetes, Temporal or the network.
import { Buffer } from 'node:buffer';
import process from 'node:process';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import test from 'node:test';
import * as T from './story-execution-fixture/target.mjs';
import {
  createJournal,
  JournalError,
} from './story-execution-fixture/journal.mjs';

const RUN = '11111111-1111-4111-8111-111111111111';
const SHA = 'a'.repeat(40);
const PID = 4242;
const TICKS = '987654';
const INODE = 55501;
const CTX = 'kind-offscreen-dev';
const sha = (b) => createHash('sha256').update(b).digest('hex');
const UID = process.getuid();

function statLine(ticks = TICKS, state = 'S') {
  // comm contains spaces and ')' to prove parsing after the final ')'.
  const f = Array.from({ length: 19 }, (_, i) => String(i + 4));
  f[19 - 4 + 0] = f[19 - 4];
  return `${PID} (kube ) ctl) ${state} ${['1', '1', '1', '0', '-1', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0', '0'].join(' ')} ${ticks} 0`;
}
function netTcp(rows) {
  const head =
    '  sl  local_address rem_address   st tx_queue rx_queue tr tm->when retrnsmt   uid  timeout inode';
  return [
    head,
    ...rows.map(
      ([addr, port, st, inode], i) =>
        `   ${i}: ${addr}:${port} 00000000:0000 ${st} 00000000:00000000 00:00000000 00000000  1000        0 ${inode} 1 0 100 0 0 10 0`,
    ),
  ].join('\n');
}

function world(over = {}) {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-target-')),
  );
  const home = path.join(root, 'home');
  const checkout = path.join(root, 'checkout');
  fs.mkdirSync(home, { mode: 0o700 });
  fs.mkdirSync(checkout);
  const kubectlPath = path.join(root, 'kubectl');
  fs.writeFileSync(kubectlPath, 'bin', { mode: 0o755 });
  const kubeconfigPath = path.join(root, 'kubeconfig');
  const kubeBytes = 'apiVersion: v1\n';
  fs.writeFileSync(kubeconfigPath, kubeBytes, { mode: 0o600 });
  const pg = {
    systemIdentifier: '7123456789012345678',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRole: 'mig_role',
    migrationRoleOid: 16402,
    runtimeRole: 'run_role',
    runtimeRoleOid: 16403,
    migrationUrlFile: path.join(root, 'mig.url'),
    runtimeUrlFile: path.join(root, 'run.url'),
  };
  fs.writeFileSync(
    pg.migrationUrlFile,
    `postgresql://mig_role:pw@127.0.0.1:55432/offscreen_db_test\n`,
    { mode: 0o600 },
  );
  fs.writeFileSync(
    pg.runtimeUrlFile,
    `postgresql://run_role:pw@127.0.0.1:55432/offscreen_db_test\n`,
    { mode: 0o600 },
  );
  const forward = {
    pid: PID,
    startTicks: TICKS,
    localAddress: '127.0.0.1',
    localPort: 7233,
    kubectlPath,
    kubeconfigPath,
    kubeconfigSha: sha(kubeBytes),
  };
  const target = {
    ok: true,
    profileId: 'dev',
    clusterName: 'offscreen-dev',
    contextName: CTX,
    port: 18080,
    baselineUid: 'uid-baseline',
  };
  const manifest = {
    schema: 'story-execution-qualification.v1',
    sourceSha: SHA,
    runId: RUN,
    suite: 'native-a',
    postgres: pg,
    temporal: { target, forward },
    authorization: {
      exclusiveDb: true,
      installSchemaAndGrants: true,
      nativeNamespaceAndOwnedRuns: true,
    },
    leasePath: path.join(
      home,
      '.offscreen',
      'qualification',
      'db-claims',
      `${pg.systemIdentifier}-${pg.databaseOid}`,
    ),
    journalPath: path.join(
      checkout,
      '.offscreen',
      'qualification',
      RUN,
      'journal.jsonl',
    ),
  };
  const argv = T.expectedForwardArgv(forward, CTX);
  const files = {
    [`/proc/${PID}/stat`]: statLine(),
    [`/proc/${PID}/status`]: `Name:\tkubectl\nUid:\t${UID}\t${UID}\t${UID}\t${UID}\n`,
    [`/proc/${PID}/cmdline`]: Buffer.from(`${argv.join('\0')}\0`),
    [`/proc/${PID}/net/tcp`]: netTcp([['0100007F', '1C41', '0A', INODE]]),
    [`/proc/${PID}/net/tcp6`]: netTcp([]),
    '/proc/self/stat': statLine('111'),
  };
  const links = {
    [`/proc/${PID}/exe`]: kubectlPath,
    [`/proc/${PID}/ns/net`]: 'net:[4026531992]',
    '/proc/self/ns/net': 'net:[4026531992]',
    [`/proc/${PID}/fd/3`]: `socket:[${INODE}]`,
    [`/proc/${PID}/fd/4`]: 'anon_inode:[eventpoll]',
  };
  const w = {
    root,
    home,
    checkout,
    manifest,
    files,
    links,
    pg,
    forward,
    procUid: UID,
    calls: [],
    dbCalls: 0,
    dbIdentity: null,
  };
  w.proc = {
    readFile: (p) => {
      if (!(p in w.files)) throw new Error('ENOENT');
      const v = w.files[p];
      return Buffer.isBuffer(v) ? v : Buffer.from(v);
    },
    readlink: (p) => {
      if (!(p in w.links)) throw new Error('ENOENT');
      return w.links[p];
    },
    realpath: (p) => {
      if (!(p in w.links)) throw new Error('ENOENT');
      return w.links[p];
    },
    stat: (p) =>
      p === `/proc/${PID}`
        ? { uid: w.procUid }
        : fs.statSync(p.startsWith('/proc/') ? w.links[p] : p),
    lstat: (p) => fs.lstatSync(p),
    readdir: (p) => (p === `/proc/${PID}/fd` ? ['3', '4'] : []),
    uid: () => UID,
    pid: () => 7777,
  };
  const svc = {
    metadata: {
      name: 'temporal-frontend',
      namespace: 'offscreen-dev-temporal',
      uid: 'svc-uid',
    },
    spec: {
      ports: [{ port: 7233, protocol: 'TCP', targetPort: 7233, name: 'grpc' }],
    },
  };
  const slices = {
    items: [
      {
        metadata: {
          ownerReferences: [
            { kind: 'Service', name: 'temporal-frontend', uid: 'svc-uid' },
          ],
        },
        ports: [{ name: 'grpc', port: 7233, protocol: 'TCP' }],
        endpoints: [
          {
            conditions: { ready: true },
            targetRef: {
              kind: 'Pod',
              name: 'temporal-frontend-0',
              uid: 'pod-uid',
            },
          },
        ],
      },
    ],
  };
  w.svc = svc;
  w.slices = slices;
  w.baseRun = (command, args) => {
    w.calls.push([command, ...args]);
    const out = (o) => ({
      ok: true,
      status: 0,
      stdout: JSON.stringify(o),
      stderr: '',
      timedOut: false,
      missing: false,
    });
    if (command === kubectlPath) {
      if (args.includes('service')) return out(w.svc);
      if (args.some((a) => String(a).startsWith('endpointslices')))
        return out(w.slices);
    }
    return {
      ok: false,
      status: 1,
      stdout: '',
      stderr: '',
      timedOut: false,
      missing: false,
    };
  };
  w.assertPlatformTarget = (id, { run }) => {
    assert.equal(id, 'dev');
    const r = run('kubectl', [
      '--context',
      CTX,
      'config',
      'view',
      '--minify',
      '-o',
      'json',
    ]);
    w.calls.push(['assert-ran', r.ok]);
    return { ...w.targetResult(target) };
  };
  w.targetResult = (t) => t;
  w.readDbIdentity = async () => {
    w.dbCalls += 1;
    return (
      w.dbIdentity ?? {
        systemIdentifier: pg.systemIdentifier,
        serverVersion: 180007,
        host: '127.0.0.1',
        port: 55432,
        database: 'offscreen_db_test',
        databaseOid: 16401,
        migrationRoleOid: 16402,
        runtimeRoleOid: 16403,
        otherSessions: 0,
      }
    );
  };
  Object.assign(w, over);
  return w;
}

const admit = (w, extra = {}) =>
  T.admitTarget({
    manifestObject: w.manifest,
    suite: 'native-a',
    native: true,
    authorizeDisposable: true,
    ...extra,
    deps: {
      fs,
      proc: w.proc,
      home: w.home,
      checkout: w.checkout,
      baseRun: w.baseRun,
      assertPlatformTarget: (...a) => w.assertPlatformTarget(...a),
      readDbIdentity: () => w.readDbIdentity(),
    },
  });
const noMutation = (w) => {
  assert.equal(fs.existsSync(w.manifest.leasePath), false, 'no lease claimed');
  assert.equal(
    fs.existsSync(path.join(w.checkout, '.offscreen')),
    false,
    'no journal created',
  );
};
const refusesWith = async (w, code, extra) => {
  await assert.rejects(
    admit(w, extra),
    (e) => e instanceof T.TargetRefusal && e.code === code,
    `expected ${code}`,
  );
  noMutation(w);
};

test('positive: native admission verifies forward, target, service, db, claims lease and journals', async () => {
  const w = world();
  const a = await admit(w);
  assert.equal(a.forward.socketInode, INODE);
  assert.equal(a.service.serviceUid, 'svc-uid');
  assert.equal(a.service.endpoints[0].pod, 'temporal-frontend-0');
  assert.ok(fs.statSync(w.manifest.leasePath).isDirectory());
  assert.equal(fs.statSync(w.manifest.leasePath).mode & 0o777, 0o700);
  const lease = JSON.parse(
    fs.readFileSync(path.join(w.manifest.leasePath, 'owner.json'), 'utf8'),
  );
  assert.deepEqual(
    [lease.runId, lease.sourceSha, lease.pid, lease.startTicks, lease.phase],
    [RUN, SHA, 7777, '111', 'admitted'],
  );
  const lines = fs
    .readFileSync(w.manifest.journalPath, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map((l) => l.kind),
    ['intent.admission', 'outcome.admission'],
  );
  // every kubectl invocation carried the same explicit kubeconfig and kubectl path
  const kube = w.calls.filter((c) => c[0] === w.forward.kubectlPath);
  assert.ok(kube.length >= 3);
  for (const c of kube)
    assert.deepEqual(c.slice(1, 3), ['--kubeconfig', w.forward.kubeconfigPath]);
  // no secret in journal or lease
  const text =
    fs.readFileSync(w.manifest.journalPath, 'utf8') + JSON.stringify(lease);
  assert.equal(/pw@|postgresql:/.test(text), false);
  // namespace intent journaled only after a fresh recheck
  const seq = a.journalNamespaceIntent({
    namespaceName: 'offscreen-agent-poc-00000000000040008000000000000001',
  });
  assert.equal(seq, 3);
});

test('positive: SQL-only suite performs no forward or native check', async () => {
  const w = world();
  w.manifest.temporal = null;
  w.manifest.suite = 'sql-a';
  w.manifest.authorization.nativeNamespaceAndOwnedRuns = false;
  w.proc.readFile = (p) =>
    p === '/proc/self/stat'
      ? Buffer.from(statLine('111'))
      : assert.fail(`unexpected proc read ${p}`);
  w.baseRun = () => assert.fail('no kubectl for SQL suite');
  const a = await admit(w, { suite: 'sql-a', native: false });
  assert.equal(a.forward, null);
  assert.throws(
    () => a.recheckNative(),
    (e) => e.code === 'sql-suite-no-native',
  );
  assert.throws(
    () => a.journalNamespaceIntent({}),
    (e) => e.code === 'missing-native-authorization',
  );
});

const forwardNegatives = {
  'wrong PID reuse (start ticks differ)': [
    (w) => {
      w.files[`/proc/${PID}/stat`] = statLine('1');
    },
    'forward-pid-reused',
  ],
  'zombie process': [
    (w) => {
      w.files[`/proc/${PID}/stat`] = statLine(TICKS, 'Z');
    },
    'forward-process-dead',
  ],
  'wrong uid': [
    (w) => {
      w.files[`/proc/${PID}/status`] = `Uid:\t0\t0\t0\t0\n`;
    },
    'forward-uid',
  ],
  'different network namespace': [
    (w) => {
      w.links[`/proc/${PID}/ns/net`] = 'net:[1]';
    },
    'forward-netns',
  ],
  'wrong exe': [
    (w) => {
      const o = path.join(w.root, 'other');
      fs.writeFileSync(o, 'x', { mode: 0o755 });
      w.links[`/proc/${PID}/exe`] = o;
    },
    'forward-exe',
  ],
  'wrong argv (extra flag)': [
    (w) => {
      w.files[`/proc/${PID}/cmdline`] = Buffer.from(
        `${[...T.expectedForwardArgv(w.forward, CTX), '--v=9'].join('\0')}\0`,
      );
    },
    'forward-argv',
  ],
  'wrong argv (other context)': [
    (w) => {
      w.files[`/proc/${PID}/cmdline`] = Buffer.from(
        `${T.expectedForwardArgv(w.forward, 'kind-release').join('\0')}\0`,
      );
    },
    'forward-argv',
  ],
  'wrapper argv (no trailing NUL)': [
    (w) => {
      w.files[`/proc/${PID}/cmdline`] = Buffer.from(
        T.expectedForwardArgv(w.forward, CTX).join('\0'),
      );
    },
    'forward-argv',
  ],
  'wildcard listener': [
    (w) => {
      w.files[`/proc/${PID}/net/tcp`] = netTcp([
        ['00000000', '1C41', '0A', INODE],
      ]);
    },
    'forward-listener-address',
  ],
  'ipv6 listener only': [
    (w) => {
      w.files[`/proc/${PID}/net/tcp`] = netTcp([]);
      w.files[`/proc/${PID}/net/tcp6`] = netTcp([
        ['00000000000000000000000001000000', '1C41', '0A', INODE],
      ]);
    },
    'forward-listener-address',
  ],
  'second listener on port (v4 + v6)': [
    (w) => {
      w.files[`/proc/${PID}/net/tcp6`] = netTcp([
        ['00000000000000000000000000000000', '1C41', '0A', 9],
      ]);
    },
    'forward-listener-count',
  ],
  'no listener (reachability not enough)': [
    (w) => {
      w.files[`/proc/${PID}/net/tcp`] = netTcp([
        ['0100007F', '1C41', '01', INODE],
      ]);
    },
    'forward-listener-count',
  ],
  'listener owned by another process (inode not in fds)': [
    (w) => {
      w.links[`/proc/${PID}/fd/3`] = 'socket:[999]';
    },
    'forward-socket-not-owned',
  ],
  'proc unreadable': [
    (w) => {
      delete w.files[`/proc/${PID}/cmdline`];
    },
    'forward-proc-unreadable',
  ],
  'kubeconfig changed since attestation': [
    (w) => {
      fs.writeFileSync(w.forward.kubeconfigPath, 'changed\n');
    },
    'forward-kubeconfig-sha-mismatch',
  ],
  'kubeconfig group-readable': [
    (w) => {
      fs.chmodSync(w.forward.kubeconfigPath, 0o640);
    },
    'kubeconfig-mode',
  ],
};
for (const [name, [mutate, code]] of Object.entries(forwardNegatives)) {
  test(`negative forward: ${name} refuses before any DB read or mutation`, async () => {
    const w = world();
    mutate(w);
    await refusesWith(w, code);
    assert.equal(w.dbCalls, 0);
  });
}

test('negative: forward changing between probes refuses', async () => {
  const w = world();
  let n = 0;
  const orig = w.proc.readFile;
  w.proc.readFile = (p) => {
    if (p === `/proc/${PID}/net/tcp` && ++n === 2)
      return Buffer.from(netTcp([['0100007F', '1C41', '0A', INODE + 1]]));
    return orig(p);
  };
  w.links[`/proc/${PID}/fd/5`] = `socket:[${INODE + 1}]`;
  const rd = w.proc.readdir;
  w.proc.readdir = (p) => (p === `/proc/${PID}/fd` ? ['3', '4', '5'] : rd(p));
  await refusesWith(w, 'forward-changed-during-probe');
});

test('negative target/service/kubeconfig: wrong context, service, endpoint, no ambient fallback', async () => {
  let w = world();
  w.targetResult = (t) => ({ ...t, contextName: 'kind-other' });
  await refusesWith(w, 'target-mismatch');
  assert.equal(w.dbCalls, 0);

  w = world();
  w.targetResult = (t) => ({ ...t, baselineUid: 'other-uid' });
  await refusesWith(w, 'target-mismatch');

  w = world();
  w.svc.metadata.uid = '';
  await refusesWith(w, 'service-identity');

  w = world();
  w.svc.spec.ports[0].port = 7234;
  await refusesWith(w, 'service-port');

  w = world();
  w.slices.items[0].metadata.ownerReferences[0].uid = 'foreign-service';
  await refusesWith(w, 'service-endpoint');

  w = world();
  w.slices.items[0].endpoints[0].conditions.ready = false;
  await refusesWith(w, 'service-endpoint');

  w = world();
  w.slices.items[0].endpoints[0].targetRef.kind = 'Node';
  await refusesWith(w, 'service-endpoint');

  w = world();
  w.slices.items[0].ports[0].port = 9999;
  await refusesWith(w, 'service-endpoint');

  // explicit adapter refuses a kubeconfig override and never calls an ambient kubectl
  const calls = [];
  const run = T.makeExplicitKubeconfigRun({
    kubectlPath: '/k',
    kubeconfigPath: '/c',
    baseRun: (...a) => {
      calls.push(a);
      return { ok: true };
    },
  });
  run('kubectl', ['get', 'x']);
  run('kind', ['get', 'clusters']);
  assert.deepEqual(calls, [
    ['/k', ['--kubeconfig', '/c', 'get', 'x'], undefined],
    ['kind', ['get', 'clusters'], undefined],
  ]);
  assert.throws(
    () => run('kubectl', ['--kubeconfig', '/other', 'get']),
    (e) => e.code === 'kubectl-kubeconfig-override',
  );
});

test('negative authorization: missing explicit grants and native auth refuse before any check', async () => {
  let w = world();
  await refusesWith(w, 'missing-cli-authorization', {
    authorizeDisposable: false,
  });
  assert.equal(w.calls.length, 0);

  for (const field of ['exclusiveDb', 'installSchemaAndGrants']) {
    w = world();
    w.manifest.authorization[field] = false;
    await refusesWith(w, 'authorization-db');
  }
  w = world();
  w.manifest.authorization.nativeNamespaceAndOwnedRuns = false; // native suite without native grant
  await refusesWith(w, 'authorization-native');
  w = world();
  w.manifest.authorization.nativeNamespaceAndOwnedRuns = 'true';
  await refusesWith(w, 'authorization-native-type');
  w = world();
  w.manifest.temporal = null; // native suite without a forward manifest
  await assert.rejects(admit(w), (e) => e instanceof T.TargetRefusal);
  noMutation(w);
  // SQL suite carrying the native grant or a temporal section refuses
  w = world();
  await assert.rejects(
    admit(w, { native: false, suite: 'native-a' }),
    (e) => e.code === 'authorization-native',
  );
  noMutation(w);
  assert.equal(w.calls.length, 0);
});

test('negative manifest: closed keys and field bounds', async () => {
  const cases = [
    [
      'unknown top key',
      (m) => {
        m.extra = 1;
      },
      'manifest-keys',
    ],
    [
      'missing key',
      (m) => {
        delete m.leasePath;
      },
      'manifest-keys',
    ],
    [
      'unknown pg key',
      (m) => {
        m.postgres.extra = 1;
      },
      'manifest-keys',
    ],
    [
      'schema',
      (m) => {
        m.schema = 'v2';
      },
      'manifest-schema',
    ],
    [
      'short sha',
      (m) => {
        m.sourceSha = 'abc';
      },
      'manifest-source-sha',
    ],
    [
      'uppercase sha',
      (m) => {
        m.sourceSha = 'A'.repeat(40);
      },
      'manifest-source-sha',
    ],
    [
      'non-v4 run id',
      (m) => {
        m.runId = '11111111-1111-1111-8111-111111111111';
      },
      'manifest-run-id',
    ],
    [
      'suite mismatch',
      (m) => {
        m.suite = 'other';
      },
      'manifest-suite',
    ],
    [
      'pg host',
      (m) => {
        m.postgres.host = 'localhost';
      },
      'pg-host',
    ],
    [
      'pg database',
      (m) => {
        m.postgres.database = 'offscreen_db';
      },
      'pg-database',
    ],
    [
      'pg version',
      (m) => {
        m.postgres.serverVersion = 170000;
      },
      'pg-server-version',
    ],
    [
      'pg port',
      (m) => {
        m.postgres.port = 0;
      },
      'pg-port',
    ],
    [
      'sysid too big',
      (m) => {
        m.postgres.systemIdentifier = '18446744073709551616';
      },
      'pg-system-identifier',
    ],
    [
      'oid zero',
      (m) => {
        m.postgres.databaseOid = 0;
      },
      'pg-oid',
    ],
    [
      'role interpolation',
      (m) => {
        m.postgres.runtimeRole = 'a; drop';
      },
      'pg-role-name',
    ],
    [
      'same role',
      (m) => {
        m.postgres.runtimeRole = m.postgres.migrationRole;
      },
      'pg-roles-not-distinct',
    ],
    [
      'same role oid',
      (m) => {
        m.postgres.runtimeRoleOid = m.postgres.migrationRoleOid;
      },
      'pg-roles-not-distinct',
    ],
    [
      'relative url file',
      (m) => {
        m.postgres.runtimeUrlFile = 'run.url';
      },
      'pg-url-file-path',
    ],
    [
      'lease keyed by run id',
      (m) => {
        m.leasePath = path.join(path.dirname(m.leasePath), RUN);
      },
      'lease-path',
    ],
    [
      'journal outside checkout run dir',
      (m) => {
        m.journalPath = '/tmp/journal.jsonl';
      },
      'journal-path',
    ],
    [
      'forward listener port',
      (m) => {
        m.temporal.forward.localPort = 7234;
      },
      'forward-listener',
    ],
    [
      'forward wildcard address',
      (m) => {
        m.temporal.forward.localAddress = '0.0.0.0';
      },
      'forward-listener',
    ],
    [
      'forward relative kubectl',
      (m) => {
        m.temporal.forward.kubectlPath = 'kubectl';
      },
      'forward-path',
    ],
    [
      'target profile',
      (m) => {
        m.temporal.target.profileId = 'release';
      },
      'target-profile',
    ],
  ];
  for (const [name, mutate, code] of cases) {
    const w = world();
    mutate(w.manifest);
    await assert.rejects(
      admit(w),
      (e) => e instanceof T.TargetRefusal && e.code === code,
      name,
    );
    noMutation(w);
    assert.equal(w.dbCalls, 0, name);
  }
});

test('negative url files: mode, symlink, role, host, options, multiple', async () => {
  const cases = [
    [
      'group readable',
      (w) => fs.chmodSync(w.pg.runtimeUrlFile, 0o640),
      'url-file-mode',
    ],
    [
      'symlink',
      (w) => {
        const t = `${w.pg.runtimeUrlFile}.t`;
        fs.renameSync(w.pg.runtimeUrlFile, t);
        fs.symlinkSync(t, w.pg.runtimeUrlFile);
      },
      'url-file-not-regular',
    ],
    [
      'wrong role',
      (w) =>
        fs.writeFileSync(
          w.pg.runtimeUrlFile,
          'postgresql://mig_role:pw@127.0.0.1:55432/offscreen_db_test\n',
          { mode: 0o600 },
        ),
      'url-role',
    ],
    [
      'alternate host',
      (w) =>
        fs.writeFileSync(
          w.pg.runtimeUrlFile,
          'postgresql://run_role:pw@10.0.0.5:55432/offscreen_db_test\n',
          { mode: 0o600 },
        ),
      'url-host-port',
    ],
    [
      'wrong db',
      (w) =>
        fs.writeFileSync(
          w.pg.runtimeUrlFile,
          'postgresql://run_role:pw@127.0.0.1:55432/offscreen_db\n',
          { mode: 0o600 },
        ),
      'url-database',
    ],
    [
      'unknown option',
      (w) =>
        fs.writeFileSync(
          w.pg.runtimeUrlFile,
          'postgresql://run_role:pw@127.0.0.1:55432/offscreen_db_test?host=evil\n',
          { mode: 0o600 },
        ),
      'url-options',
    ],
    [
      'two urls',
      (w) =>
        fs.writeFileSync(
          w.pg.runtimeUrlFile,
          'postgresql://run_role:pw@127.0.0.1:55432/offscreen_db_test\nx\n',
          { mode: 0o600 },
        ),
      'url-file-not-single',
    ],
    [
      'missing file',
      (w) => fs.rmSync(w.pg.migrationUrlFile),
      'url-file-unreadable',
    ],
  ];
  for (const [name, mutate, code] of cases) {
    const w = world();
    mutate(w);
    await assert.rejects(
      admit(w),
      (e) => e instanceof T.TargetRefusal && e.code === code,
      name,
    );
    noMutation(w);
    assert.equal(w.dbCalls, 0, name);
  }
});

test('negative db identity and exclusive lease: mismatch, borrowers, reuse, no adoption, no runtime connection', async () => {
  let w = world();
  w.dbIdentity = {
    systemIdentifier: '1',
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRoleOid: 16402,
    runtimeRoleOid: 16403,
    otherSessions: 0,
  };
  await refusesWith(w, 'db-identity-mismatch');

  w = world();
  w.dbIdentity = {
    systemIdentifier: w.pg.systemIdentifier,
    serverVersion: 180007,
    host: '127.0.0.1',
    port: 55432,
    database: 'offscreen_db_test',
    databaseOid: 16401,
    migrationRoleOid: 16402,
    runtimeRoleOid: 16403,
    otherSessions: 1,
  };
  await refusesWith(w, 'db-other-borrowers');

  // second admission for the same physical DB (even a fresh run id / cleanly completed) refuses; no adoption
  w = world();
  await admit(w);
  const second = world();
  second.home = w.home;
  second.manifest.leasePath = w.manifest.leasePath;
  await assert.rejects(admit(second), (e) => e.code === 'lease-exists');
  assert.equal(fs.existsSync(path.join(second.checkout, '.offscreen')), false);
  // crash between mkdir and record also stays a refusal (directory without record)
  const w3 = world();
  fs.mkdirSync(w3.manifest.leasePath, { recursive: true, mode: 0o700 });
  await assert.rejects(admit(w3), (e) => e.code === 'lease-exists');
  assert.equal(fs.existsSync(path.join(w3.checkout, '.offscreen')), false);
});

test('lease recheck detects a changed owner record and namespace intent then refuses', async () => {
  const w = world();
  const a = await admit(w);
  const file = path.join(w.manifest.leasePath, 'owner.json');
  const rec = JSON.parse(fs.readFileSync(file, 'utf8'));
  rec.phase = 'quiescent';
  fs.writeFileSync(file, `${JSON.stringify(rec)}\n`, { mode: 0o600 });
  assert.throws(
    () => a.recheckLease(),
    (e) => e.code === 'lease-record-changed',
  );
  const before = fs.readFileSync(w.manifest.journalPath, 'utf8');
  assert.throws(
    () => a.journalNamespaceIntent({ n: 1 }),
    (e) => e.code === 'lease-record-changed',
  );
  assert.equal(
    fs.readFileSync(w.manifest.journalPath, 'utf8'),
    before,
    'no namespace intent journaled on refusal',
  );
});

test('namespace intent refuses and journals nothing when the forward changes after admission', async () => {
  const w = world();
  const a = await admit(w);
  const before = fs.readFileSync(w.manifest.journalPath, 'utf8');
  w.files[`/proc/${PID}/stat`] = statLine('2');
  assert.throws(
    () => a.journalNamespaceIntent({ n: 1 }),
    (e) => e.code === 'forward-pid-reused',
  );
  assert.equal(fs.readFileSync(w.manifest.journalPath, 'utf8'), before);
});

test('proc parsers: stat field 22 after final paren, tcp little-endian loopback', () => {
  assert.deepEqual(T.parseProcStat(statLine('42')), {
    state: 'S',
    startTicks: '42',
  });
  assert.throws(
    () => T.parseProcStat('garbage'),
    (e) => e.code === 'proc-stat-malformed',
  );
  const l = T.parseProcNetTcp(
    netTcp([
      ['0100007F', '1C41', '0A', 5],
      ['0100007F', '1C42', '01', 6],
    ]),
    4,
  );
  assert.deepEqual(l, [
    { family: 4, address: '0100007F', port: 7233, inode: 5 },
  ]);
  assert.throws(
    () => T.parseProcNetTcp('h\nbad line', 4),
    (e) => e.code === 'proc-net-malformed',
  );
});

test('journal: exclusive creation, latch on unsafe or failed write, no secrets, no reuse', () => {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-journal-')),
  );
  const jp = path.join(
    root,
    '.offscreen',
    'qualification',
    RUN,
    'journal.jsonl',
  );
  const j = createJournal({ journalPath: jp, runId: RUN, checkout: root });
  assert.equal(fs.statSync(jp).mode & 0o777, 0o600);
  assert.throws(
    () => createJournal({ journalPath: jp, runId: RUN, checkout: root }),
    (e) => e.code === 'EEXIST',
  );
  assert.throws(
    () =>
      createJournal({
        journalPath: path.join(root, 'elsewhere.jsonl'),
        runId: RUN,
        checkout: root,
      }),
    JournalError,
  );
  const i = j.intent('start', { workflowId: 'w', digest: 'ab' });
  assert.throws(() => j.outcome(99, 'start', {}), JournalError);
  j.outcome(i, 'start', { result: 'unknown' });
  assert.throws(() => j.intent('bad', { databaseUrl: 'x' }), JournalError);
  assert.equal(j.latched, true);
  assert.throws(
    () => j.intent('after', { a: 1 }),
    (e) => e.message === 'journal latched',
  );
  const j2root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-journal-')),
  );
  const j2 = createJournal({
    journalPath: path.join(
      j2root,
      '.offscreen',
      'qualification',
      RUN,
      'journal.jsonl',
    ),
    runId: RUN,
    checkout: j2root,
  });
  assert.throws(
    () => j2.intent('x', { v: 'postgresql://u:p@h/d' }),
    JournalError,
  );
  assert.equal(j2.latched, true);
  const lines = fs
    .readFileSync(jp, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l));
  assert.deepEqual(
    lines.map((l) => l.seq),
    [1, 2],
  );
  assert.equal(
    lines[1].prev,
    createHash('sha256').update(JSON.stringify(lines[0])).digest('hex'),
  );
});
