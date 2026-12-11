import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import {
  acceptEngine,
  main,
  realIo,
  sameBindSource,
  verifyBindMounts,
} from './docker-identity.mjs';

const P = '/home/u/proj/infra/development/postgres-init.sh';
const P2 = '/home/u/proj/.offscreen-dev-runtime/redis/users.acl';
const DISTRO = 'Ubuntu-24.04';
const sha = (s) => createHash('sha256').update(s, 'utf8').digest('hex');
const HASH = sha(P);
const OPAQUE = `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/${DISTRO}/${HASH}`;
const entryPath = (distro, hash) =>
  `/mnt/wsl/docker-desktop-bind-mounts/${distro}/${hash}`;
const unc = (distro, p) =>
  `\\\\wsl.localhost\\${distro}${p.replaceAll('/', '\\')}`;

const stat = (kind, dev, ino, target) => ({
  kind,
  dev,
  ino,
  target,
  isFile: () => kind === 'file',
  isDirectory: () => kind === 'dir',
  isSymbolicLink: () => kind === 'symlink',
});
const enoent = () => Object.assign(new Error('ENOENT'), { code: 'ENOENT' });

// The ONE positive opaque fixture. Every negative changes exactly one property of it.
function fixture() {
  return {
    wslRoot: `\\\\wsl.localhost\\${DISTRO}\\`,
    wslFails: false,
    nodes: new Map([
      [P, stat('file', 2096n, 1919765n)],
      [entryPath(DISTRO, HASH), stat('file', 2096n, 1919765n)],
    ]),
    real: new Map(),
    statThrows: new Set(),
    desktopMarker: true,
  };
}
function makeIo(f) {
  const follow = (p) => {
    const n = f.nodes.get(p);
    if (!n) throw enoent();
    return n.kind === 'symlink' ? follow(n.target) : n;
  };
  return {
    statSync: (p) => {
      if (f.statThrows.has(p))
        throw Object.assign(new Error('EIO'), { code: 'EIO' });
      return follow(p);
    },
    lstatSync: (p) => {
      if (f.statThrows.has(p))
        throw Object.assign(new Error('EIO'), { code: 'EIO' });
      const n = f.nodes.get(p);
      if (!n) throw enoent();
      return n;
    },
    realpathSync: (p) => f.real.get(p) ?? p,
    existsSync: (p) =>
      p === '/mnt/wsl/docker-desktop' ? f.desktopMarker : f.nodes.has(p),
    wslpath: (p) => {
      if (f.wslFails) throw new Error('wslpath failed');
      return p === '/' ? f.wslRoot : unc(DISTRO, p);
    },
  };
}
const run = (mutate, reported = OPAQUE, intended = P) => {
  const f = fixture();
  mutate?.(f);
  return sameBindSource(reported, intended, makeIo(f));
};

test('positives: exact, UNC, opaque', () => {
  assert.deepEqual(run(null, P, P), { ok: true, via: 'exact' });
  assert.deepEqual(run(null, unc(DISTRO, P), P), { ok: true, via: 'unc' });
  assert.deepEqual(run(null), { ok: true, via: 'opaque' });
  // exact needs no wslpath at all
  assert.equal(run((f) => (f.wslFails = true), P, P).ok, true);
});

const NEG = [
  [
    'inode differs',
    (f) => f.nodes.set(P, stat('file', 2096n, 1919766n)),
    'inode-mismatch',
  ],
  [
    'dev differs (equal inode)',
    (f) => f.nodes.set(P, stat('file', 2097n, 1919765n)),
    'dev-mismatch',
  ],
  [
    'entry is a symlink to the right inode',
    (f) => {
      const e = entryPath(DISTRO, HASH);
      f.nodes.set(e, stat('symlink', 0n, 0n, P));
    },
    'entry-not-regular',
  ],
  [
    'entry is a directory',
    (f) => f.nodes.set(entryPath(DISTRO, HASH), stat('dir', 2096n, 1919765n)),
    'entry-not-regular',
  ],
  [
    'entry missing',
    (f) => f.nodes.delete(entryPath(DISTRO, HASH)),
    'entry-absent',
  ],
  [
    'entry stale after replacement (old inode)',
    (f) => f.nodes.set(entryPath(DISTRO, HASH), stat('file', 2096n, 1919700n)),
    'inode-mismatch',
  ],
  [
    'entry stat throws',
    (f) => f.statThrows.add(entryPath(DISTRO, HASH)),
    'stat-failed',
  ],
  [
    'intended source is a directory',
    (f) => f.nodes.set(P, stat('dir', 2096n, 1919765n)),
    'not-a-file',
  ],
  [
    'realpath differs (symlink swap)',
    (f) => f.real.set(P, '/elsewhere/postgres-init.sh'),
    'realpath-differs',
  ],
  [
    'derived distro differs',
    (f) => (f.wslRoot = '\\\\wsl.localhost\\Other\\'),
    'opaque-distro-mismatch',
  ],
  ['wslpath fails', (f) => (f.wslFails = true), 'wslpath-failed'],
  [
    'wslpath output malformed',
    (f) => (f.wslRoot = '/home'),
    'distro-underivable',
  ],
];
for (const [name, mutate, code] of NEG) {
  test(`opaque negative: ${name} -> ${code}`, () => {
    assert.deepEqual(run(mutate), { ok: false, code });
  });
}

const HASH_NEG = [
  [
    'hash of another path (hard link / foreign checkout)',
    `${DISTRO}/${sha(P2)}`,
    'hash-mismatch',
    true,
  ],
  ['64-char non-hex hash', `${DISTRO}/${'z'.repeat(64)}`, 'opaque-malformed'],
  ['uppercase hash', `${DISTRO}/${HASH.toUpperCase()}`, 'opaque-malformed'],
  ['short hash', `${DISTRO}/${HASH.slice(0, 63)}`, 'opaque-malformed'],
  ['reported distro differs', `Other/${HASH}`, 'opaque-distro-mismatch'],
  ['extra path segment', `${DISTRO}/${HASH}/x`, 'opaque-malformed'],
];
for (const [name, tail, code, linked] of HASH_NEG) {
  test(`opaque negative: ${name} -> ${code}`, () => {
    const reported = `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/${tail}`;
    const r = run(
      linked
        ? (f) =>
            f.nodes.set(
              entryPath(DISTRO, sha(P2)),
              stat('file', 2096n, 1919765n),
            ) // same inode
        : null,
      reported,
    );
    assert.deepEqual(r, { ok: false, code });
  });
}

test('primary negatives each assert a distinct code', () => {
  const codes = NEG.filter(
    ([n]) => !n.includes('stale') && !n.includes('directory'),
  ).map(([, , c]) => c);
  assert.equal(new Set(codes).size, codes.length);
  assert.ok(codes.includes('hash-mismatch') === false); // hash codes come from HASH_NEG
  const all = new Set([...codes, ...HASH_NEG.map(([, , c]) => c)]);
  assert.equal(all.size, codes.length + 2); // + hash-mismatch + opaque-malformed (distro-mismatch already in NEG)
});

test('BigInt: inodes equal after Number precision loss are unequal as BigInt', () => {
  const a = 9007199254740993n;
  const b = 9007199254740992n;
  assert.equal(Number(a), Number(b));
  assert.deepEqual(
    run(
      (f) =>
        f.nodes.set(entryPath(DISTRO, HASH), stat('file', 2096n, a)) &&
        f.nodes.set(P, stat('file', 2096n, b)),
    ),
    {
      ok: false,
      code: 'inode-mismatch',
    },
  );
  assert.equal(
    run((f) => {
      f.nodes.set(entryPath(DISTRO, HASH), stat('file', 2096n, a));
      f.nodes.set(P, stat('file', 2096n, a));
    }).ok,
    true,
  );
});

test('UNC refusals', () => {
  const bad = (reported, code) =>
    assert.deepEqual(run(null, reported, P), { ok: false, code });
  bad(unc('Other', P), 'unc-distro-mismatch');
  bad(unc('ubuntu-24.04', P), 'unc-distro-mismatch'); // case variant of distro
  bad(unc(DISTRO, P) + '\\', 'unc-path-mismatch'); // trailing separator
  bad(unc(DISTRO, P).replaceAll('\\home', '/home'), 'unc-distro-mismatch'); // separator variant (distro swallows the tail)
  bad(unc(DISTRO, P2), 'unc-path-mismatch');
  bad(
    unc(DISTRO, P).replace('wsl.localhost', 'WSL.LOCALHOST'),
    'unc-path-mismatch',
  ); // host case
  bad('\\\\server\\share\\x', 'unc-path-mismatch');
  assert.deepEqual(
    run((f) => (f.wslFails = true), unc(DISTRO, P)),
    { ok: false, code: 'wslpath-failed' },
  );
});

test('wslpath strict-parse refusals', () => {
  for (const root of [
    '',
    '\\\\wsl.localhost\\\\',
    '\\\\wsl.localhost\\Ubuntu',
    '\\\\wsl.localhost\\U\\x\\',
    '\\\\wsl$\\Ubuntu\\',
    'C:\\',
    '\\\\wsl.localhost\\Ubuntu-24.04\\\n',
    '/',
  ]) {
    assert.deepEqual(
      run((f) => (f.wslRoot = root), unc(DISTRO, P)),
      { ok: false, code: 'distro-underivable' },
      JSON.stringify(root),
    );
  }
  assert.deepEqual(
    run((f) => (f.wslRoot = undefined)),
    { ok: false, code: 'distro-underivable' },
  );
});

test('decoy: distro comes from wslpath, never the environment', () => {
  const saved = process.env.WSL_DISTRO_NAME;
  process.env.WSL_DISTRO_NAME = 'Decoy';
  try {
    const real = (f) => (f.wslRoot = '\\\\wsl.localhost\\Real\\');
    const f = fixture();
    real(f);
    f.nodes.set(entryPath('Real', sha(P)), stat('file', 2096n, 1919765n));
    const io = makeIo(f);
    const mk = (d) =>
      `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/${d}/${sha(P)}`;
    assert.equal(sameBindSource(mk('Real'), P, io).ok, true);
    assert.deepEqual(sameBindSource(mk('Decoy'), P, io), {
      ok: false,
      code: 'opaque-distro-mismatch',
    });
    assert.deepEqual(sameBindSource(unc('Decoy', P), P, io), {
      ok: false,
      code: 'unc-distro-mismatch',
    });
    assert.deepEqual(sameBindSource(unc('Real', P), P, io), {
      ok: false,
      code: 'unc-path-mismatch',
    }); // fake wslpath answers Ubuntu
  } finally {
    if (saved === undefined) delete process.env.WSL_DISTRO_NAME;
    else process.env.WSL_DISTRO_NAME = saved;
  }
});

test('other reported shapes and the absence of any label input', () => {
  assert.deepEqual(run(null, '/run/desktop/mnt/host/wsl/other/x', P), {
    ok: false,
    code: 'source-mismatch',
  });
  assert.deepEqual(run(null, '/home/u/proj/infra/development/', P), {
    ok: false,
    code: 'source-mismatch',
  });
  assert.deepEqual(run(null, 5, P), { ok: false, code: 'source-mismatch' });
  assert.equal(sameBindSource.length, 3); // (reported, intended, io): no label parameter
  assert.equal(verifyBindMounts.length, 3);
});

// ---------------------------------------------------------------- verifyBindMounts

function twoFileIo() {
  const f = fixture();
  f.nodes.set(P2, stat('file', 2096n, 1919800n));
  f.nodes.set(entryPath(DISTRO, sha(P2)), stat('file', 2096n, 1919800n));
  return f;
}
const op = (p) =>
  `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/${DISTRO}/${sha(p)}`;

test('verifyBindMounts one-to-one', () => {
  const io = makeIo(twoFileIo());
  assert.deepEqual(verifyBindMounts([op(P), unc(DISTRO, P2)], [P, P2], io), {
    ok: true,
    via: 'opaque,unc',
  });
  assert.deepEqual(verifyBindMounts([unc(DISTRO, P2), P], [P, P2], io), {
    ok: true,
    via: 'unc,exact',
  });
  // two reported sources resolving to one entry
  assert.deepEqual(verifyBindMounts([op(P), unc(DISTRO, P)], [P, P2], io), {
    ok: false,
    code: 'ambiguous',
  });
  // one reported source matching two intended entries (same path listed twice)
  assert.deepEqual(verifyBindMounts([op(P)], [P, P], io), {
    ok: false,
    code: 'ambiguous',
  });
  // reported source with no intended match
  assert.deepEqual(verifyBindMounts([op(P), unc('Other', P2)], [P, P2], io), {
    ok: false,
    code: 'unmatched-reported',
  });
  assert.deepEqual(verifyBindMounts([op(P), '/x'], [P], io), {
    ok: false,
    code: 'unmatched-reported',
  });
  // expected mount missing
  assert.deepEqual(verifyBindMounts([op(P)], [P, P2], io), {
    ok: false,
    code: 'missing-expected',
  });
  assert.deepEqual(verifyBindMounts([], [P], io), {
    ok: false,
    code: 'missing-expected',
  });
  assert.deepEqual(verifyBindMounts([], [], io), { ok: true, via: '' });
  // label-only: right labels cannot be passed at all; a bad opaque source is unmatched
  assert.deepEqual(
    verifyBindMounts(
      [
        `/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/${DISTRO}/${'0'.repeat(64)}`,
      ],
      [P],
      io,
    ),
    { ok: false, code: 'unmatched-reported' },
  );
});

// ---------------------------------------------------------------- engine

const PIPE = 'npipe:////./pipe/dockerDesktopLinuxEngine';
const GOOD = {
  context: 'desktop-linux',
  host: PIPE,
  skipTlsVerify: false,
  probe: 'docker-desktop|linux|Docker Desktop\n',
};
const engine = (over, mutate) => {
  const f = fixture();
  mutate?.(f);
  return acceptEngine({ ...GOOD, ...over }, makeIo(f));
};

test('engine: positives', () => {
  assert.deepEqual(engine({}), { ok: true, via: 'desktop-pipe' });
  assert.deepEqual(engine({ skipTlsVerify: 'false' }), {
    ok: true,
    via: 'desktop-pipe',
  });
  assert.deepEqual(
    engine({
      context: 'default',
      host: 'unix:///var/run/docker.sock',
      probe: '',
    }),
    { ok: true, via: 'unix-socket' },
  );
});

const ENGINE_NEG = [
  [
    'wrong context name on the exact pipe',
    { context: 'other' },
    null,
    'engine-context',
  ],
  [
    'other pipe',
    { host: 'npipe:////./pipe/docker_engine' },
    null,
    'engine-host',
  ],
  ['pipe case variant', { host: PIPE.toLowerCase() }, null, 'engine-host'],
  ['tcp', { host: 'tcp://127.0.0.1:2375' }, null, 'engine-host'],
  ['ssh', { host: 'ssh://u@h' }, null, 'engine-host'],
  ['fd', { host: 'fd://' }, null, 'engine-host'],
  ['bare unix scheme without path', { host: 'unix:///' }, null, 'engine-host'],
  ['SkipTLSVerify true', { skipTlsVerify: true }, null, 'engine-tls'],
  ['SkipTLSVerify string true', { skipTlsVerify: 'true' }, null, 'engine-tls'],
  [
    'probe OperatingSystem differs',
    { probe: 'docker-desktop|linux|Ubuntu' },
    null,
    'engine-probe',
  ],
  ['probe empty (docker failed)', { probe: '' }, null, 'engine-probe'],
  [
    'probe with trailing junk',
    { probe: 'docker-desktop|linux|Docker Desktop \n' },
    null,
    'engine-probe',
  ],
  [
    'missing /mnt/wsl/docker-desktop',
    {},
    (f) => (f.desktopMarker = false),
    'engine-absent',
  ],
  ['distro underivable', {}, (f) => (f.wslRoot = 'x'), 'distro-underivable'],
  ['wslpath fails', {}, (f) => (f.wslFails = true), 'wslpath-failed'],
];
for (const [name, over, mutate, code] of ENGINE_NEG) {
  test(`engine negative: ${name} -> ${code}`, () => {
    assert.deepEqual(engine(over, mutate), { ok: false, code });
  });
}
test('engine: single-property negatives cover distinct codes', () => {
  assert.equal(new Set(ENGINE_NEG.map((n) => n[3])).size, 7);
});

// ---------------------------------------------------------------- real io and CLI

test('realIo: fixed base, bigint stat, argv-only wslpath', () => {
  const io = realIo();
  assert.equal(typeof io.statSync('/').ino, 'bigint');
  assert.equal(typeof io.lstatSync('/').dev, 'bigint');
  assert.equal(io.existsSync('/definitely/not/here'), false);
  assert.equal(io.realpathSync('/'), '/');
  assert.equal(realIo.length, 0); // no parameter can override the base
});

test('CLI: argv shapes, exit codes, no docker for non-pipe endpoints', () => {
  const f = twoFileIo();
  const io = makeIo(f);
  const probes = [];
  const probe = (c) => (
    probes.push(c),
    'docker-desktop|linux|Docker Desktop\n'
  );
  assert.deepEqual(
    main(['engine', 'desktop-linux', PIPE, 'false'], { io, probe }),
    { code: 0, out: 'ok desktop-pipe\n', err: '' },
  );
  assert.deepEqual(probes, ['desktop-linux']);
  assert.equal(
    main(['engine', 'x', 'tcp://h:1', 'false'], { io, probe }).err,
    'refuse engine-host\n',
  );
  assert.equal(
    main(['engine', 'x', PIPE, 'false'], { io, probe }).err,
    'refuse engine-context\n',
  );
  assert.equal(
    main(['engine', 'default', 'unix:///run/d.sock', 'false'], { io, probe })
      .code,
    0,
  );
  assert.deepEqual(probes, ['desktop-linux']); // probe only ran for the pipe candidate
  assert.equal(main(['engine', 'a'], { io }).code, 2);
  const file = JSON.stringify({
    reported: [op(P), unc(DISTRO, P2)],
    intended: [
      'infra/development/postgres-init.sh',
      '.offscreen-dev-runtime/redis/users.acl',
    ],
  });
  const readFile = () => file;
  assert.deepEqual(
    main(['verify', '/home/u/proj', 'f.json'], { io, readFile }),
    { code: 0, out: 'ok opaque,unc\n', err: '' },
  );
  const bad = JSON.stringify({
    reported: [op(P)],
    intended: [
      'infra/development/postgres-init.sh',
      '.offscreen-dev-runtime/redis/users.acl',
    ],
  });
  assert.equal(
    main(['verify', '/home/u/proj', 'f.json'], { io, readFile: () => bad }).err,
    'refuse missing-expected\n',
  );
  assert.equal(
    main(['verify', 'relative', 'f.json'], { io, readFile }).code,
    2,
  );
  assert.equal(
    main(['verify', '/r', 'f.json'], { io, readFile: () => 'not json' }).code,
    2,
  );
  assert.equal(main(['bogus'], { io }).code, 2);
});

// ---------------------------------------------------------------- mutation self-check

// Weakened variants: (reported, P, io) -> boolean accepted. Each must disagree with the expected
// verdict on at least one named case below, else the suite would not notice the weakening.
const HEX = /^[0-9a-f]{64}$/;
const PRE = '/run/desktop/mnt/host/wsl/docker-desktop-bind-mounts/';
function weak(opts) {
  return (reported, p, io) => {
    if (!reported.startsWith(PRE)) return reported === p;
    if (opts.prefixOnly) return true;
    const [d, h] = reported.slice(PRE.length).split('/');
    const distro = /^\\\\wsl\.localhost\\([^\\]+)\\$/.exec(io.wslpath('/'))[1];
    if (!opts.noDistro && d !== distro) return false;
    if (!HEX.test(h ?? '')) return false;
    if (!opts.noHash && sha(p) !== h) return false;
    if (!opts.noRealpath && io.realpathSync(p) !== p) return false;
    if (opts.hashOnly) return true;
    let e;
    try {
      e = (opts.noLstat ? io.statSync : io.lstatSync)(entryPath(d, h));
    } catch {
      return false;
    }
    if (!opts.noLstat && (e.isSymbolicLink() || !e.isFile())) return false;
    const s = io.statSync(p);
    const num = opts.numberInodes ? Number : (x) => x;
    return num(e.ino) === num(s.ino) && e.dev === s.dev;
  };
}
const A = 9007199254740993n;
const B = 9007199254740992n;
const CASES = [
  ['positive opaque', null, OPAQUE, true],
  ...NEG.filter(
    ([n]) => !/wslpath|derived distro|directory|stat throws/.test(n),
  ).map(([n, m]) => [`neg: ${n}`, m, OPAQUE, false]),
  [
    'neg: derived distro differs',
    (f) => (f.wslRoot = '\\\\wsl.localhost\\Other\\'),
    OPAQUE,
    false,
  ],
  [
    'neg: hard link (other path hash, same inode)',
    (f) =>
      f.nodes.set(entryPath(DISTRO, sha(P2)), stat('file', 2096n, 1919765n)),
    `${PRE}${DISTRO}/${sha(P2)}`,
    false,
  ],
  [
    'neg: Number-equal BigInt-unequal inode',
    (f) => {
      f.nodes.set(entryPath(DISTRO, HASH), stat('file', 2096n, A));
      f.nodes.set(P, stat('file', 2096n, B));
    },
    OPAQUE,
    false,
  ],
  [
    'neg: prefix only (hash of nothing)',
    null,
    `${PRE}${DISTRO}/${'0'.repeat(64)}`,
    false,
  ],
  [
    'neg: path hash but no entry',
    (f) => f.nodes.delete(entryPath(DISTRO, HASH)),
    OPAQUE,
    false,
  ],
];
const WEAK = [
  ['prefix-only', { prefixOnly: true }, 'neg: prefix only (hash of nothing)'],
  ['hash-only', { hashOnly: true }, 'neg: inode differs'],
  [
    'inode-only',
    { noHash: true, noDistro: true },
    'neg: hard link (other path hash, same inode)',
  ],
  ['no distro check', { noDistro: true }, 'neg: derived distro differs'],
  ['no lstat', { noLstat: true }, 'neg: entry is a symlink to the right inode'],
  ['no realpath', { noRealpath: true }, 'neg: realpath differs (symlink swap)'],
  [
    'Number inodes',
    { numberInodes: true },
    'neg: Number-equal BigInt-unequal inode',
  ],
];
test('mutation self-check: the real verifier and each weakened variant', () => {
  const verdict = (fn, mutate, reported) => {
    const f = fixture();
    mutate?.(f);
    try {
      return fn(reported, P, makeIo(f));
    } catch {
      return false;
    }
  };
  for (const [name, mutate, reported, expected] of CASES)
    assert.equal(
      sameBindSource(
        reported,
        P,
        (() => {
          const f = fixture();
          mutate?.(f);
          return makeIo(f);
        })(),
      ).ok,
      expected,
      `real: ${name}`,
    );
  for (const [label, opts, caughtBy] of WEAK) {
    const fn = weak(opts);
    const caught = CASES.filter(
      ([, m, r, exp]) => verdict(fn, m, r) !== exp,
    ).map(([n]) => n);
    assert.ok(
      caught.includes(caughtBy),
      `${label} must be caught by "${caughtBy}"; caught by: ${caught.join(' | ')}`,
    );
  }
  // control: the unweakened reference is caught by nothing
  assert.deepEqual(
    CASES.filter(([, m, r, exp]) => verdict(weak({}), m, r) !== exp),
    [],
  );
});
