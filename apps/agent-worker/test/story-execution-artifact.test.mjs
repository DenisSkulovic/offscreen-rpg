// D06 E1 D6-AC-H01 H04 offline checks: compiled-artifact identity and the explicit clean/frozen/forced build step.
// A synthetic checkout (no pnpm, no tsc, no network) stands in for the workspace; this is not build or runtime evidence.
import process from 'node:process';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { URL, fileURLToPath } from 'node:url';
import test from 'node:test';
import {
  NATIVE_CLOSURE_ROOTS,
  NATIVE_HARNESS_FILES,
  NATIVE_RECEIPT_SCHEMA,
  RECEIPT_SCHEMA,
  SQL_CLOSURE_ROOTS,
  SQL_HARNESS_FILES,
  harnessSpecifiers,
  computeArtifactIdentity,
  makeBuildReceipt,
  receiptPath,
  verifyArtifactIdentity,
} from './story-execution-fixture/artifact-identity.mjs';
import {
  BUILD_COMMANDS,
  closureDirs,
  runQualificationBuild,
} from './story-execution-qualification-build.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const SHA = 'a'.repeat(40);
const UID = process.getuid();

function write(file, text, mode) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, mode ? { mode } : undefined);
}

/** root/packages/{db,outbox,story-execution} with dist, linked from the app; pg/drizzle in a pnpm-style store. */
function checkout() {
  const root = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-art-')),
  );
  write(path.join(root, 'pnpm-lock.yaml'), 'lock: 1\n');
  write(path.join(root, 'node_modules', '.pnpm', 'lock.yaml'), 'lock: 1\n');
  const store = (name, version, deps = {}) => {
    const dir = path.join(
      root,
      'node_modules',
      '.pnpm',
      `${name}@${version}`,
      'node_modules',
      name,
    );
    write(
      path.join(dir, 'package.json'),
      JSON.stringify({ name, version, dependencies: deps }),
    );
    return dir;
  };
  const drizzle = store('drizzle-orm', '0.45.2');
  const pg = store('pg', '8.23.0');
  const temporal = store('@temporalio/common', '1.24.0');
  const pkgs = {
    '@offscreen/db': {
      dir: 'packages/foundation/db',
      deps: { pg: '8.23.0', 'drizzle-orm': '0.45.2' },
    },
    '@offscreen/outbox': {
      dir: 'packages/platform/outbox',
      deps: { '@offscreen/db': 'workspace:*', 'drizzle-orm': '0.45.2' },
    },
    '@offscreen/story-execution': {
      dir: 'packages/domain/story-execution',
      deps: {
        '@offscreen/db': 'workspace:*',
        '@offscreen/outbox': 'workspace:*',
        'drizzle-orm': '0.45.2',
      },
    },
  };
  for (const [name, { dir, deps }] of Object.entries(pkgs)) {
    const abs = path.join(root, dir);
    write(
      path.join(abs, 'package.json'),
      JSON.stringify({ name, version: '0.0.0', dependencies: deps }),
    );
    write(path.join(abs, 'dist', 'index.js'), `export const n = '${name}';\n`);
    write(path.join(abs, 'dist', 'sub', 'x.js'), 'export const x = 1;\n');
    fs.mkdirSync(path.join(abs, 'node_modules'), { recursive: true });
    if (deps.pg) fs.symlinkSync(pg, path.join(abs, 'node_modules', 'pg'));
    if (deps['drizzle-orm'])
      fs.symlinkSync(drizzle, path.join(abs, 'node_modules', 'drizzle-orm'));
    fs.mkdirSync(path.join(abs, 'node_modules', '@offscreen'), {
      recursive: true,
    });
    for (const dep of Object.keys(deps))
      if (dep.startsWith('@offscreen/'))
        fs.symlinkSync(
          path.join(root, pkgs[dep].dir),
          path.join(abs, 'node_modules', dep),
        );
    fs.mkdirSync(
      path.join(root, 'apps', 'agent-worker', 'node_modules', '@offscreen'),
      { recursive: true },
    );
    fs.symlinkSync(
      abs,
      path.join(root, 'apps', 'agent-worker', 'node_modules', name),
    );
  }
  // harness: the files the SQL path loads; direct externals resolve from the agent-worker app itself
  const app = path.join(root, 'apps', 'agent-worker');
  SQL_HARNESS_FILES.forEach((rel, i) =>
    write(
      path.join(app, 'test', rel),
      i === 0
        ? "import { a } from '@temporalio/common';\nimport 'node:fs';\nconst m = await import('pg');\n"
        : '// none\n',
    ),
  );
  fs.mkdirSync(path.join(app, 'node_modules', '@temporalio'), {
    recursive: true,
  });
  fs.symlinkSync(
    temporal,
    path.join(app, 'node_modules', '@temporalio', 'common'),
  );
  fs.symlinkSync(pg, path.join(app, 'node_modules', 'pg'));
  fs.symlinkSync(drizzle, path.join(app, 'node_modules', 'drizzle-orm'));
  return { root, pkgs, store: { pg, drizzle, temporal } };
}

function issue(c, over = {}) {
  const identity = computeArtifactIdentity({
    checkout: c.root,
    sourceSha: SHA,
    fs,
  });
  const receipt = {
    ...makeBuildReceipt({ identity, command: ['install', 'build'] }),
    ...over,
  };
  const file = receiptPath(c.root, SHA);
  write(file, `${JSON.stringify(receipt)}\n`, 0o600);
  fs.chmodSync(file, 0o600);
  return { file, receipt, identity };
}
const verify = (c, sha = SHA) =>
  verifyArtifactIdentity({ checkout: c.root, sourceSha: sha, uid: UID, fs });
const refused = (c, code, sha) =>
  assert.throws(
    () => verify(c, sha),
    (e) => e.name === 'ArtifactRefusal' && e.code === code,
    code,
  );

test('identity covers every workspace closure root, transitive workspace deps and the resolved external closure', () => {
  const c = checkout();
  const id = computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs });
  assert.deepEqual(
    id.workspace.map((w) => w.name),
    [...SQL_CLOSURE_ROOTS].sort(),
  );
  assert.deepEqual(id.external.map((e) => `${e.name}@${e.version}`).sort(), [
    '@temporalio/common@1.24.0',
    'drizzle-orm@0.45.2',
    'pg@8.23.0',
  ]);
  assert.match(id.closureSha256, /^[0-9a-f]{64}$/);
  assert.deepEqual(
    computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs }),
    id,
    'deterministic',
  );
});

test('a matching receipt verifies and reports only safe facts', () => {
  const c = checkout();
  issue(c);
  const out = verify(c);
  assert.equal(out.workspacePackages, 3);
  assert.equal(out.externalPackages, 3);
  assert.match(out.closureSha256, /^[0-9a-f]{64}$/);
});

test('stale, changed, missing or unbound compiled evidence is refused', () => {
  const edits = {
    'artifact-closure-changed (dist file edited)': (c) =>
      write(path.join(c.root, 'packages/foundation/db/dist/index.js'), 'tampered\n'),
    'artifact-closure-changed (dist file added)': (c) =>
      write(path.join(c.root, 'packages/platform/outbox/dist/extra.js'), 'x\n'),
    'artifact-closure-changed (dist file removed)': (c) =>
      fs.rmSync(path.join(c.root, 'packages/platform/outbox/dist/sub/x.js')),
    'artifact-closure-changed (external version moved)': (c) =>
      write(
        path.join(c.store.pg, 'package.json'),
        JSON.stringify({ name: 'pg', version: '8.24.0' }),
      ),
    'artifact-closure-changed (external bytes moved)': (c) =>
      write(
        path.join(c.store.drizzle, 'package.json'),
        JSON.stringify({
          name: 'drizzle-orm',
          version: '0.45.2',
          dependencies: {},
          extra: 1,
        }),
      ),
  };
  for (const [name, edit] of Object.entries(edits)) {
    const c = checkout();
    issue(c);
    edit(c);
    refused(c, name.split(' ')[0]);
  }
  {
    const c = checkout();
    issue(c);
    fs.rmSync(path.join(c.root, 'packages/foundation/db/dist'), { recursive: true });
    refused(c, 'artifact-dist-missing');
  }
  {
    const c = checkout();
    issue(c);
    fs.rmSync(path.join(c.root, 'packages/foundation/db/dist/sub'), { recursive: true });
    fs.rmSync(path.join(c.root, 'packages/foundation/db/dist/index.js'));
    refused(c, 'artifact-dist-missing'); // an empty dist is not evidence
  }
  {
    const c = checkout();
    issue(c);
    write(path.join(c.root, 'pnpm-lock.yaml'), 'lock: 2\n');
    refused(c, 'artifact-lock-changed');
  }
  {
    const c = checkout();
    issue(c);
    write(path.join(c.root, 'node_modules/.pnpm/lock.yaml'), 'lock: 2\n');
    refused(c, 'artifact-lock-changed');
  }
});

test('lockfile agreement alone is never enough: matching lock with stale dist still refuses', () => {
  const c = checkout();
  issue(c);
  write(
    path.join(c.root, 'packages/domain/story-execution/dist/index.js'),
    'rebuilt from other source\n',
  );
  refused(c, 'artifact-closure-changed');
});

test('receipt custody: missing, other SHA, bad schema, weak build flags, wrong mode or symlink refuse', () => {
  {
    const c = checkout();
    refused(c, 'artifact-receipt-missing');
  }
  {
    const c = checkout();
    issue(c);
    refused(c, 'artifact-receipt-missing', 'b'.repeat(40)); // a receipt for another candidate is not this one
  }
  for (const [over, code] of [
    [{ schema: 'other' }, 'artifact-receipt-schema'],
    [{ sourceSha: 'b'.repeat(40) }, 'artifact-receipt-source'],
    [
      { build: { clean: true, frozen: true, forced: false, command: ['x'] } },
      'artifact-receipt-build-flags',
    ],
    [
      { build: { clean: false, frozen: true, forced: true, command: ['x'] } },
      'artifact-receipt-build-flags',
    ],
    [
      { build: { clean: true, frozen: false, forced: true, command: ['x'] } },
      'artifact-receipt-build-flags',
    ],
    [
      { build: { clean: true, frozen: true, forced: true, command: [] } },
      'artifact-receipt-build-flags',
    ],
    [{ lockSha256: 'nope' }, 'artifact-receipt-lock'],
  ]) {
    const c = checkout();
    issue(c, over);
    refused(c, code);
  }
  {
    const c = checkout();
    const { file } = issue(c);
    fs.chmodSync(file, 0o644);
    refused(c, 'artifact-receipt-mode');
  }
  {
    const c = checkout();
    const { file } = issue(c);
    fs.renameSync(file, `${file}.orig`);
    fs.symlinkSync(`${file}.orig`, file);
    refused(c, 'artifact-receipt-not-regular');
  }
  {
    const c = checkout();
    const { file } = issue(c);
    fs.writeFileSync(file, '{broken');
    refused(c, 'artifact-receipt-malformed');
  }
  assert.equal(RECEIPT_SCHEMA, 'story-execution-build-receipt.v1');
});

// ---------- explicit build step ----------

function fakeGit(c, { head = SHA, dirty = '' } = {}) {
  return (...args) => {
    if (args[0] === 'rev-parse') return `${head}\n`;
    if (args[0] === 'status') return dirty;
    throw new Error('unexpected git');
  };
}

test('build step: frozen install, dist removed before a forced build, then a protected receipt that verifies', () => {
  const c = checkout();
  const order = [];
  runQualificationBuild({
    checkout: c.root,
    sourceSha: SHA,
    fs,
    git: fakeGit(c),
    run: (argv) => {
      order.push(argv.join(' '));
      if (argv.includes('turbo')) {
        // clean: every closure dist is gone when the forced build starts
        for (const { dir } of Object.values(c.pkgs))
          assert.equal(fs.existsSync(path.join(c.root, dir, 'dist')), false);
        for (const { dir } of Object.values(c.pkgs))
          write(path.join(c.root, dir, 'dist', 'index.js'), 'fresh\n');
      }
    },
  });
  assert.equal(order[0], BUILD_COMMANDS.install.join(' '));
  assert.match(order[0], /--frozen-lockfile/);
  assert.match(order[1], /turbo run build --force/);
  for (const r of SQL_CLOSURE_ROOTS)
    assert.ok(order[1].includes(`--filter=${r}...`));
  const st = fs.lstatSync(receiptPath(c.root, SHA));
  assert.equal(st.mode & 0o777, 0o600);
  assert.equal(verify(c).workspacePackages, 3);
});

test('build step refuses a dirty tree, a different HEAD and a build that dirties the tree, and records no receipt', () => {
  const cases = [
    [{ dirty: ' M x\n' }, /not clean/],
    [{ head: 'b'.repeat(40) }, /HEAD is not the source SHA/],
  ];
  for (const [opts, re] of cases) {
    const c = checkout();
    let ran = 0;
    assert.throws(
      () =>
        runQualificationBuild({
          checkout: c.root,
          sourceSha: SHA,
          fs,
          git: fakeGit(c, opts),
          run: () => {
            ran += 1;
          },
        }),
      re,
    );
    assert.equal(ran, 0, 'nothing runs before the clean/HEAD gate');
    assert.equal(fs.existsSync(receiptPath(c.root, SHA)), false);
  }
  {
    const c = checkout();
    let status = 0;
    assert.throws(
      () =>
        runQualificationBuild({
          checkout: c.root,
          sourceSha: SHA,
          fs,
          git: (...a) =>
            a[0] === 'rev-parse'
              ? `${SHA}\n`
              : status++ === 0
                ? ''
                : '?? stray\n',
          run: () => undefined,
        }),
      /dirtied the checkout/,
    );
    assert.equal(fs.existsSync(receiptPath(c.root, SHA)), false);
  }
});

test('build step is inert on import and refuses bad direct arguments', () => {
  const file = path.join(HERE, 'story-execution-qualification-build.mjs');
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'se-art-direct-'));
  const imp = spawnSync(
    process.execPath,
    [
      '-e',
      `import(${JSON.stringify(new URL('./story-execution-qualification-build.mjs', import.meta.url).href)}).then(()=>console.log('ok'))`,
    ],
    { encoding: 'utf8', env: { PATH: process.env.PATH, HOME: home } },
  );
  assert.equal(imp.status, 0);
  assert.equal(imp.stdout.trim(), 'ok');
  for (const argv of [
    [],
    ['--source-sha'],
    ['--source-sha', 'zz'],
    ['--source-sha', SHA, 'extra'],
  ]) {
    const r = spawnSync(process.execPath, [file, ...argv], {
      encoding: 'utf8',
      env: { PATH: process.env.PATH, HOME: home },
    });
    assert.equal(r.status, 1, JSON.stringify(argv));
    assert.match(r.stderr, /FAILED/);
  }
  assert.deepEqual(fs.readdirSync(home), []);
});

test('H04 direct harness imports enter the identity and resolve from the agent-worker app', () => {
  const c = checkout();
  assert.deepEqual(harnessSpecifiers(fs, c.root), ['@temporalio/common', 'pg']);
  const id = computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs });
  assert.ok(id.harness.includes('@temporalio/common'));
  assert.ok(
    id.external.some(
      (e) => e.name === '@temporalio/common' && e.version === '1.24.0',
    ),
  );
  // changing that package changes the closure, so a receipt for the old one refuses
  issue(c);
  write(
    path.join(c.store.temporal, 'package.json'),
    JSON.stringify({ name: '@temporalio/common', version: '1.25.0' }),
  );
  refused(c, 'artifact-closure-changed');
});

test('H04 a harness import that does not resolve from the app, or a missing harness file, refuses', () => {
  {
    const c = checkout();
    fs.rmSync(path.join(c.root, 'apps/agent-worker/node_modules/@temporalio'), {
      recursive: true,
    });
    assert.throws(
      () => computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs }),
      (e) => e.code === 'artifact-unresolved:@temporalio/common',
    );
  }
  {
    const c = checkout();
    fs.rmSync(
      path.join(c.root, 'apps/agent-worker/test', SQL_HARNESS_FILES[3]),
    );
    assert.throws(
      () => computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs }),
      (e) => e.code === 'artifact-harness-file-missing',
    );
  }
});

test('H04 workspace packages must belong to the selected checkout before anything is deleted or trusted', () => {
  const c = checkout();
  const other = fs.realpathSync(
    fs.mkdtempSync(path.join(os.tmpdir(), 'se-foreign-')),
  );
  write(
    path.join(other, 'package.json'),
    JSON.stringify({ name: '@offscreen/db', version: '0.0.0' }),
  );
  write(path.join(other, 'dist', 'keep.js'), 'foreign\n');
  const link = path.join(
    c.root,
    'apps/agent-worker/node_modules/@offscreen/db',
  );
  fs.rmSync(link);
  fs.symlinkSync(other, link);
  // the identity refuses a foreign workspace
  assert.throws(
    () => computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs }),
    (e) => e.code === 'artifact-workspace-foreign',
  );
  // the build step refuses before running install/build or removing any dist, foreign or owned
  assert.throws(() => closureDirs(fs, c.root), /outside the selected checkout/);
  let ran = 0;
  assert.throws(
    () =>
      runQualificationBuild({
        checkout: c.root,
        sourceSha: SHA,
        fs,
        git: fakeGit(c),
        run: () => {
          ran += 1;
        },
      }),
    /outside the selected checkout/,
  );
  assert.equal(ran, 0);
  assert.equal(
    fs.existsSync(path.join(other, 'dist', 'keep.js')),
    true,
    'foreign dist untouched',
  );
  assert.equal(
    fs.existsSync(path.join(c.root, 'packages/platform/outbox/dist/index.js')),
    true,
    'owned dist untouched',
  );
  assert.equal(fs.existsSync(receiptPath(c.root, SHA)), false);
});

test('H04 build ownership: every deletable directory is a real package directory inside the checkout', () => {
  const c = checkout();
  const dirs = closureDirs(fs, c.root)
    .map((d) => path.relative(c.root, d))
    .sort();
  assert.deepEqual(dirs, [
    'packages/foundation/db',
    'packages/domain/story-execution',
    'packages/platform/outbox',
  ]);
});

// ---- D6-N03 native scope: distinct receipt discriminator, native executable closure ----

/** The SQL checkout plus the native closure: temporal-runtime workspace package and the agent-worker app's own dist. */
function nativeCheckout() {
  const c = checkout();
  const app = path.join(c.root, 'apps', 'agent-worker');
  write(
    path.join(app, 'package.json'),
    JSON.stringify({ name: '@offscreen/agent-worker', version: '0.0.0' }),
  );
  write(
    path.join(app, 'dist', 'workloads', 'narrative', 'host.js'),
    'export {};\n',
  );
  const rt = path.join(c.root, 'packages', 'foundation', 'temporal-runtime');
  write(
    path.join(rt, 'package.json'),
    JSON.stringify({
      name: '@offscreen/temporal-runtime',
      version: '0.0.0',
      dependencies: { '@temporalio/common': '1.24.0' },
    }),
  );
  write(path.join(rt, 'dist', 'index.js'), 'export const r = 1;\n');
  fs.mkdirSync(path.join(rt, 'node_modules', '@temporalio'), {
    recursive: true,
  });
  fs.symlinkSync(
    c.store.temporal,
    path.join(rt, 'node_modules', '@temporalio', 'common'),
  );
  fs.symlinkSync(
    rt,
    path.join(app, 'node_modules', '@offscreen', 'temporal-runtime'),
  );
  for (const rel of NATIVE_HARNESS_FILES)
    if (!fs.existsSync(path.join(app, 'test', rel)))
      write(path.join(app, 'test', rel), '// none\n');
  return c;
}
function issueNative(c, over = {}) {
  const identity = computeArtifactIdentity({
    checkout: c.root,
    sourceSha: SHA,
    fs,
    scope: 'native',
  });
  const receipt = {
    ...makeBuildReceipt({ identity, command: ['install', 'build-native'] }),
    ...over,
  };
  const file = receiptPath(c.root, SHA, 'native');
  write(file, `${JSON.stringify(receipt)}\n`, 0o600);
  fs.chmodSync(file, 0o600);
  return { file, receipt, identity };
}
const verifyNative = (c) =>
  verifyArtifactIdentity({
    checkout: c.root,
    sourceSha: SHA,
    uid: UID,
    fs,
    scope: 'native',
  });

test('native identity covers the native roots, the app dist and the native harness; it differs from the SQL identity', () => {
  const c = nativeCheckout();
  const sql = computeArtifactIdentity({ checkout: c.root, sourceSha: SHA, fs });
  const nat = computeArtifactIdentity({
    checkout: c.root,
    sourceSha: SHA,
    fs,
    scope: 'native',
  });
  assert.equal(nat.scope, 'native');
  assert.notEqual(nat.closureSha256, sql.closureSha256);
  assert.deepEqual(
    nat.workspace.map((w) => w.name),
    [...NATIVE_CLOSURE_ROOTS].sort(),
  );
  assert.equal(nat.app.name, '@offscreen/agent-worker');
  assert.ok(nat.app.distFiles >= 1);
  assert.equal(
    NATIVE_RECEIPT_SCHEMA,
    makeBuildReceipt({ identity: nat, command: ['x'] }).schema,
  );
  issueNative(c);
  assert.equal(verifyNative(c).workspacePackages, NATIVE_CLOSURE_ROOTS.length);
});

test('a SQL-only receipt cannot authorize native execution, and a native receipt cannot authorize SQL', () => {
  const c = nativeCheckout();
  issue(c); // SQL receipt only
  assert.throws(
    () => verifyNative(c),
    (e) =>
      e.name === 'ArtifactRefusal' && e.code === 'artifact-receipt-missing',
  );
  // even placed at the native path, the SQL schema/identity is refused
  const sqlReceipt = JSON.parse(
    fs.readFileSync(receiptPath(c.root, SHA), 'utf8'),
  );
  write(
    receiptPath(c.root, SHA, 'native'),
    `${JSON.stringify(sqlReceipt)}\n`,
    0o600,
  );
  fs.chmodSync(receiptPath(c.root, SHA, 'native'), 0o600);
  assert.throws(
    () => verifyNative(c),
    (e) => e.name === 'ArtifactRefusal' && e.code === 'artifact-receipt-schema',
  );
  issueNative(c);
  fs.rmSync(receiptPath(c.root, SHA));
  assert.throws(
    () => verify(c),
    (e) =>
      e.name === 'ArtifactRefusal' && e.code === 'artifact-receipt-missing',
  );
});

test('native identity changes when the app dist or the temporal-runtime dist changes', () => {
  for (const edit of [
    (c) =>
      write(
        path.join(c.root, 'apps/agent-worker/dist/workloads/narrative/host.js'),
        'tampered\n',
      ),
    (c) =>
      write(
        path.join(c.root, 'packages/foundation/temporal-runtime/dist/index.js'),
        'tampered\n',
      ),
  ]) {
    const c = nativeCheckout();
    issueNative(c);
    edit(c);
    assert.throws(
      () => verifyNative(c),
      (e) =>
        e.name === 'ArtifactRefusal' && e.code === 'artifact-closure-changed',
    );
  }
});

test('the native build runs the native turbo filters (app included), clean and frozen, and writes the native receipt only', () => {
  const c = nativeCheckout();
  const argv = [];
  const dists = [
    ...Object.values(c.pkgs).map(({ dir }) => dir),
    'packages/foundation/temporal-runtime',
    'apps/agent-worker',
  ];
  const out = runQualificationBuild({
    checkout: c.root,
    sourceSha: SHA,
    scope: 'native',
    fs,
    git: fakeGit(c),
    run: (a) => {
      argv.push(a);
      if (a.includes('turbo'))
        for (const dir of dists)
          write(path.join(c.root, dir, 'dist', 'index.js'), 'fresh\n');
    },
  });
  assert.equal(out.file, receiptPath(c.root, SHA, 'native'));
  assert.ok(!fs.existsSync(receiptPath(c.root, SHA)), 'no SQL receipt written');
  assert.deepEqual(argv[0], [...BUILD_COMMANDS.install]);
  assert.deepEqual(argv[1], [...BUILD_COMMANDS.buildNative]);
  assert.ok(argv[1].includes('--filter=@offscreen/agent-worker...'));
  assert.ok(argv[1].includes('--filter=@offscreen/temporal-runtime...'));
  assert.ok(argv[1].includes('--force'));
  assert.ok(
    !BUILD_COMMANDS.build.includes('--filter=@offscreen/agent-worker...'),
    'SQL build contract preserved',
  );
  assert.equal(verifyNative(c).workspacePackages, NATIVE_CLOSURE_ROOTS.length);
});

test('N04: bundles the launcher builds at run time under the app dist do not change the native identity; other dist files still do', () => {
  const c = nativeCheckout();
  issueNative(c);
  const dist = path.join(c.root, 'apps/agent-worker/dist');
  write(
    path.join(dist, 'story-execution-fixture', 'workflow-bundle.js'),
    'built at run time\n',
  );
  write(path.join(dist, 'story-execution-proof', 'receipt.json'), '{}\n');
  assert.doesNotThrow(() => verifyNative(c));
  write(path.join(dist, 'workloads', 'narrative', 'extra.js'), 'x\n');
  assert.throws(
    () => verifyNative(c),
    (e) =>
      e.name === 'ArtifactRefusal' && e.code === 'artifact-closure-changed',
  );
});
