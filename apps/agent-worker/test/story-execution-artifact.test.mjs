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
  RECEIPT_SCHEMA,
  SQL_CLOSURE_ROOTS,
  computeArtifactIdentity,
  makeBuildReceipt,
  receiptPath,
  verifyArtifactIdentity,
} from './story-execution-fixture/artifact-identity.mjs';
import {
  BUILD_COMMANDS,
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
  const pkgs = {
    '@offscreen/db': {
      dir: 'packages/db',
      deps: { pg: '8.23.0', 'drizzle-orm': '0.45.2' },
    },
    '@offscreen/outbox': {
      dir: 'packages/outbox',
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
  return { root, pkgs, store: { pg, drizzle } };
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
  assert.deepEqual(
    id.external.map((e) => `${e.name}@${e.version}`),
    ['drizzle-orm@0.45.2', 'pg@8.23.0'],
  );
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
  assert.equal(out.externalPackages, 2);
  assert.match(out.closureSha256, /^[0-9a-f]{64}$/);
});

test('stale, changed, missing or unbound compiled evidence is refused', () => {
  const edits = {
    'artifact-closure-changed (dist file edited)': (c) =>
      write(path.join(c.root, 'packages/db/dist/index.js'), 'tampered\n'),
    'artifact-closure-changed (dist file added)': (c) =>
      write(path.join(c.root, 'packages/outbox/dist/extra.js'), 'x\n'),
    'artifact-closure-changed (dist file removed)': (c) =>
      fs.rmSync(path.join(c.root, 'packages/outbox/dist/sub/x.js')),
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
    fs.rmSync(path.join(c.root, 'packages/db/dist'), { recursive: true });
    refused(c, 'artifact-dist-missing');
  }
  {
    const c = checkout();
    issue(c);
    fs.rmSync(path.join(c.root, 'packages/db/dist/sub'), { recursive: true });
    fs.rmSync(path.join(c.root, 'packages/db/dist/index.js'));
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
