import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test, vi } from 'vitest';
import {
  acceptEngine,
  main,
  realIo,
  sameBindSource,
  verifyBindMounts,
} from './docker-identity.ts';
import type { Engine, IdentityIo } from './docker-identity.ts';

const P = '/home/u/proj/infra/development/postgres-init.sh';

const P2 = '/home/u/proj/.offscreen-dev-runtime/redis/users.acl';

const DISTRO = 'Ubuntu-24.04';

const OPAQUE = '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts';

const sha = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

const opaque = (path: string, distro = DISTRO) =>
  `${OPAQUE}/${distro}/${sha(path)}`;

const entryPath = (path: string, distro = DISTRO) =>
  `/mnt/wsl/docker-desktop-bind-mounts/${distro}/${sha(path)}`;

const unc = (distro: string, path: string) =>
  `\\\\wsl.localhost\\${distro}${path.replaceAll('/', '\\')}`;

const refused = (code: string) => ({ ok: false, code });

interface FakeNode {
  readonly kind: 'file' | 'dir' | 'link';
  readonly dev: bigint;
  readonly ino: bigint;
  /** What a link points to. */
  readonly target?: string;
}

const file = (ino: bigint, dev = 2096n): FakeNode => ({
  kind: 'file',
  dev,
  ino,
});

const failure = (code: string) => Object.assign(new Error(code), { code });

/**
 * A machine on which `P` is bound under its opaque name. Every refusal below changes exactly one
 * property of it.
 */
class FakeMachine implements IdentityIo {
  readonly nodes = new Map([
    [P, file(1919765n)],
    [entryPath(P), file(1919765n)],
  ]);
  readonly real = new Map<string, string>();
  readonly unreadable = new Set<string>();
  wslRoot = `\\\\wsl.localhost\\${DISTRO}\\`;
  wslFails = false;
  desktopMarker = true;

  lstatSync(path: string) {
    if (this.unreadable.has(path)) {
      throw failure('EIO');
    }
    const node = this.nodes.get(path);
    if (node === undefined) {
      throw failure('ENOENT');
    }
    return {
      dev: node.dev,
      ino: node.ino,
      isFile: () => node.kind === 'file',
      isSymbolicLink: () => node.kind === 'link',
    };
  }

  statSync(path: string) {
    return this.lstatSync(this.nodes.get(path)?.target ?? path);
  }

  realpathSync(path: string) {
    return this.real.get(path) ?? path;
  }

  existsSync(path: string) {
    return path === '/mnt/wsl/docker-desktop' && this.desktopMarker;
  }

  wslpath(path: string) {
    if (this.wslFails) {
      throw new Error('wslpath failed');
    }
    return path === '/' ? this.wslRoot : unc(DISTRO, path);
  }
}

/** The machine with one change. */
function machine(change: (io: FakeMachine) => void = () => undefined) {
  const io = new FakeMachine();
  change(io);
  return io;
}

test.each([
  ['exact', P],
  ['unc', unc(DISTRO, P)],
  ['opaque', opaque(P)],
])('a bind source is accepted in its %s spelling', (via, reported) => {
  assert.deepEqual(sameBindSource(reported, P, machine()), { ok: true, via });
});

test('the exact path needs no wslpath', () => {
  const io = machine((m) => {
    m.wslFails = true;
  });
  assert.equal(sameBindSource(P, P, io).ok, true);
});

test.each<[string, string, (io: FakeMachine) => void]>([
  ['inode differs', 'inode-mismatch', (m) => m.nodes.set(P, file(1919766n))],
  [
    'dev differs (equal inode)',
    'dev-mismatch',
    (m) => m.nodes.set(P, file(1919765n, 2097n)),
  ],
  [
    'entry is a symlink to the right inode',
    'entry-not-regular',
    (m) =>
      m.nodes.set(entryPath(P), { kind: 'link', dev: 0n, ino: 0n, target: P }),
  ],
  [
    'entry is a directory',
    'entry-not-regular',
    (m) =>
      m.nodes.set(entryPath(P), { kind: 'dir', dev: 2096n, ino: 1919765n }),
  ],
  ['entry missing', 'entry-absent', (m) => m.nodes.delete(entryPath(P))],
  [
    'entry stale after replacement (old inode)',
    'inode-mismatch',
    (m) => m.nodes.set(entryPath(P), file(1919700n)),
  ],
  ['entry stat throws', 'stat-failed', (m) => m.unreadable.add(entryPath(P))],
  [
    'intended source is a directory',
    'not-a-file',
    (m) => m.nodes.set(P, { kind: 'dir', dev: 2096n, ino: 1919765n }),
  ],
  [
    'realpath differs (symlink swap)',
    'realpath-differs',
    (m) => m.real.set(P, '/elsewhere/postgres-init.sh'),
  ],
  [
    'derived distro differs',
    'opaque-distro-mismatch',
    (m) => {
      m.wslRoot = '\\\\wsl.localhost\\Other\\';
    },
  ],
  [
    'wslpath fails',
    'wslpath-failed',
    (m) => {
      m.wslFails = true;
    },
  ],
  [
    'wslpath output malformed',
    'distro-underivable',
    (m) => {
      m.wslRoot = '/home';
    },
  ],
  [
    'inodes that only a Number would call equal',
    'inode-mismatch',
    (m) => {
      m.nodes.set(entryPath(P), file(9007199254740993n));
      m.nodes.set(P, file(9007199254740992n));
    },
  ],
])('opaque negative: %s -> %s', (_, code, change) => {
  assert.deepEqual(
    sameBindSource(opaque(P), P, machine(change)),
    refused(code),
  );
});

test.each([
  ['64-char non-hex hash', `${DISTRO}/${'z'.repeat(64)}`, 'opaque-malformed'],
  ['uppercase hash', `${DISTRO}/${sha(P).toUpperCase()}`, 'opaque-malformed'],
  ['short hash', `${DISTRO}/${sha(P).slice(0, 63)}`, 'opaque-malformed'],
  ['extra path segment', `${DISTRO}/${sha(P)}/x`, 'opaque-malformed'],
  ['reported distro differs', `Other/${sha(P)}`, 'opaque-distro-mismatch'],
  ['hash of nothing', `${DISTRO}/${'0'.repeat(64)}`, 'hash-mismatch'],
])('opaque negative: %s (%s) -> %s', (_, tail, code) => {
  assert.deepEqual(
    sameBindSource(`${OPAQUE}/${tail}`, P, machine()),
    refused(code),
  );
});

test('opaque negative: hash of another path (hard link / foreign checkout) -> hash-mismatch', () => {
  const io = machine((m) => m.nodes.set(entryPath(P2), file(1919765n)));
  assert.deepEqual(sameBindSource(opaque(P2), P, io), refused('hash-mismatch'));
});

test.each([
  ['another distro', unc('Other', P), 'unc-distro-mismatch'],
  ['a case variant', unc('ubuntu-24.04', P), 'unc-distro-mismatch'],
  [
    'a separator variant',
    unc(DISTRO, P).replaceAll('\\home', '/home'),
    'unc-distro-mismatch',
  ],
  ['a trailing separator', `${unc(DISTRO, P)}\\`, 'unc-path-mismatch'],
  ['another path', unc(DISTRO, P2), 'unc-path-mismatch'],
  [
    'a host in capitals',
    unc(DISTRO, P).replace('wsl.localhost', 'WSL.LOCALHOST'),
    'unc-path-mismatch',
  ],
  ['another server', '\\\\server\\share\\x', 'unc-path-mismatch'],
])('UNC refusals: %s', (_, reported, code) => {
  assert.deepEqual(sameBindSource(reported, P, machine()), refused(code));
});

test('UNC refusals: wslpath fails', () => {
  const io = machine((m) => {
    m.wslFails = true;
  });
  assert.deepEqual(
    sameBindSource(unc(DISTRO, P), P, io),
    refused('wslpath-failed'),
  );
});

test.each([
  '',
  '\\\\wsl.localhost\\\\',
  '\\\\wsl.localhost\\Ubuntu',
  '\\\\wsl.localhost\\U\\x\\',
  '\\\\wsl$\\Ubuntu\\',
  'C:\\',
  '\\\\wsl.localhost\\Ubuntu-24.04\\\n',
  '/',
])('wslpath strict-parse refusals: %j', (root) => {
  const io = machine((m) => {
    m.wslRoot = root;
  });
  assert.deepEqual(
    sameBindSource(unc(DISTRO, P), P, io),
    refused('distro-underivable'),
  );
});

test('decoy: distro comes from wslpath, never the environment', () => {
  vi.stubEnv('WSL_DISTRO_NAME', 'Decoy');
  assert.equal(sameBindSource(opaque(P), P, machine()).ok, true);
  assert.deepEqual(
    sameBindSource(opaque(P, 'Decoy'), P, machine()),
    refused('opaque-distro-mismatch'),
  );
  assert.deepEqual(
    sameBindSource(unc('Decoy', P), P, machine()),
    refused('unc-distro-mismatch'),
  );
});

test.each([
  '/run/desktop/mnt/host/wsl/other/x',
  '/home/u/proj/infra/development/',
  5,
  undefined,
])('any other reported source is refused: %s', (reported) => {
  assert.deepEqual(
    sameBindSource(reported, P, machine()),
    refused('source-mismatch'),
  );
});

/** A machine on which both `P` and `P2` are bound. */
const twoFiles = () =>
  machine((m) => {
    m.nodes.set(P2, file(1919800n));
    m.nodes.set(entryPath(P2), file(1919800n));
  });

test.each<[string, string[], string[], string]>([
  ['opaque and UNC', [opaque(P), unc(DISTRO, P2)], [P, P2], 'opaque,unc'],
  ['in another order', [unc(DISTRO, P2), P], [P, P2], 'unc,exact'],
  ['nothing on both sides', [], [], ''],
])(
  'verifyBindMounts one-to-one: accepted, %s',
  (_, reported, intended, via) => {
    assert.deepEqual(verifyBindMounts(reported, intended, twoFiles()), {
      ok: true,
      via,
    });
  },
);

test.each<[string, string[], string[], string]>([
  [
    'two reported sources are one file',
    [opaque(P), unc(DISTRO, P)],
    [P, P2],
    'ambiguous',
  ],
  ['one intended source is named twice', [opaque(P)], [P, P], 'ambiguous'],
  [
    'a source of another distro',
    [opaque(P), unc('Other', P2)],
    [P, P2],
    'unmatched-reported',
  ],
  ['a further source', [opaque(P), '/x'], [P], 'unmatched-reported'],
  ['a missing source', [opaque(P)], [P, P2], 'missing-expected'],
  ['no source at all', [], [P], 'missing-expected'],
])(
  'verifyBindMounts one-to-one: refused, %s',
  (_, reported, intended, code) => {
    assert.deepEqual(
      verifyBindMounts(reported, intended, twoFiles()),
      refused(code),
    );
  },
);

const PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';

const DESKTOP: Engine = {
  context: 'desktop-linux',
  host: PIPE,
  skipTlsVerify: 'false',
};

const PROBE = 'docker-desktop|linux|Docker Desktop\n';

test('engine: Docker Desktop on its own pipe is accepted', () => {
  assert.deepEqual(
    acceptEngine(DESKTOP, () => PROBE, machine()),
    { ok: true, via: 'desktop-pipe' },
  );
});

test.each<[string, Partial<Engine>, string]>([
  ['wrong context name on the exact pipe', { context: 'x' }, 'engine-context'],
  ['other pipe', { host: 'npipe:////./pipe/docker_engine' }, 'engine-host'],
  ['pipe case variant', { host: PIPE.toLowerCase() }, 'engine-host'],
  ['tcp', { host: 'tcp://127.0.0.1:2375' }, 'engine-host'],
  ['ssh', { host: 'ssh://u@h' }, 'engine-host'],
  ['fd', { host: 'fd://' }, 'engine-host'],
  ['bare unix scheme without path', { host: 'unix:///' }, 'engine-host'],
  ['SkipTLSVerify true', { skipTlsVerify: 'true' }, 'engine-tls'],
])(
  'engine negative, without asking the engine: %s (%o) -> %s',
  (_, change, code) => {
    const probe = vi.fn(() => PROBE);
    assert.deepEqual(
      acceptEngine({ ...DESKTOP, ...change }, probe, machine()),
      refused(code),
    );
    assert.equal(probe.mock.calls.length, 0);
  },
);

test.each([
  ['OperatingSystem differs', 'docker-desktop|linux|Ubuntu'],
  ['empty (docker failed)', ''],
  ['with trailing junk', 'docker-desktop|linux|Docker Desktop \n'],
])('engine negative: probe %s (%j) -> engine-probe', (_, probe) => {
  assert.deepEqual(
    acceptEngine(DESKTOP, () => probe, machine()),
    refused('engine-probe'),
  );
});

test.each<[string, string, (io: FakeMachine) => void]>([
  [
    'missing /mnt/wsl/docker-desktop',
    'engine-absent',
    (m) => {
      m.desktopMarker = false;
    },
  ],
  [
    'distro underivable',
    'distro-underivable',
    (m) => {
      m.wslRoot = 'x';
    },
  ],
  [
    'wslpath fails',
    'wslpath-failed',
    (m) => {
      m.wslFails = true;
    },
  ],
])('engine negative: %s -> %s', (_, code, change) => {
  assert.deepEqual(
    acceptEngine(DESKTOP, () => PROBE, machine(change)),
    refused(code),
  );
});

test('realIo: whole inode and device numbers, on real paths', () => {
  const io = realIo();
  assert.equal(typeof io.statSync('/').ino, 'bigint');
  assert.equal(typeof io.lstatSync('/').dev, 'bigint');
  assert.equal(io.existsSync('/definitely/not/here'), false);
  assert.equal(io.realpathSync('/'), '/');
});

test.each([
  [
    'accepted',
    ['engine', 'default', 'unix:///run/d.sock', 'false'],
    { code: 0, out: 'ok unix-socket\n', err: '' },
  ],
  [
    'refused',
    ['engine', 'x', 'tcp://h:1', 'false'],
    { code: 1, out: '', err: 'refuse engine-host\n' },
  ],
  [
    'too few arguments',
    ['engine', 'a'],
    {
      code: 2,
      out: '',
      err: 'usage: engine <context> <host> <skipTlsVerify>\n',
    },
  ],
  [
    'another command',
    ['bogus', 'a', 'b', 'c'],
    {
      code: 2,
      out: '',
      err: 'usage: engine <context> <host> <skipTlsVerify>\n',
    },
  ],
])('CLI: argv shapes, exit codes: %s', (_, argv, answer) => {
  assert.deepEqual(
    main(argv, () => PROBE, machine()),
    answer,
  );
});
