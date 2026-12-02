// D06 E1 compiled-artifact identity for the SQL qualification path (D6-AC-H01 H04). Test-only. Binds the executable
// compiled output (workspace package dist trees) and the resolved external dependency closure to the candidate:
// source SHA, lockfile, Node version. Git cleanliness and lockfile agreement alone never prove ignored dist output
// is current, so the identity is recomputed from the actual files and compared with the receipt written by the
// explicit clean+frozen+forced build step (story-execution-qualification-build.mjs). Nothing here builds or connects.
import { createHash } from 'node:crypto';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import process from 'node:process';

export const RECEIPT_SCHEMA = 'story-execution-build-receipt.v1';
/** Workspace packages whose compiled output the SQL suite executes (resolved from the agent-worker app). */
export const SQL_CLOSURE_ROOTS = Object.freeze([
  '@offscreen/story-execution',
  '@offscreen/db',
  '@offscreen/outbox',
]);
/**
 * Files the SQL path actually loads (launcher, fixture modules, real adapters). Their bare import specifiers define the
 * direct external imports that must resolve from the agent-worker app and enter the identity. Lazy native-only branches
 * inside these files (e.g. composition's @temporalio/activity) are included: a documented superset, never a subset.
 */
export const SQL_HARNESS_FILES = Object.freeze([
  'story-execution-qualification.mjs',
  ...[
    'composition',
    'faults',
    'authority',
    'admission',
    'journal',
    'owner-publication',
    'schema',
    'sql-suite',
    'sql-custody',
    'sql-dispatch',
    'sql-publication',
    'sql-schema-outbox',
    'sql-proof',
    'catalog-proof',
    'refusal-proof',
    'target',
    'database',
    'cli-adapters',
    'cli-custody',
    'scenario-router',
    'artifact-identity',
  ].map((n) => `story-execution-fixture/${n}.mjs`),
]);
export const EXPECTED_BUILD = Object.freeze({
  clean: true,
  frozen: true,
  forced: true,
});

export class ArtifactRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'ArtifactRefusal';
    this.code = code;
  }
}
const refuse = (code) => {
  throw new ArtifactRefusal(code);
};
const sha256 = (data) => createHash('sha256').update(data).digest('hex');
const SHA64 = /^[0-9a-f]{64}$/;

export const receiptPath = (checkout, sourceSha) =>
  path.join(
    checkout,
    '.offscreen',
    'qualification',
    'build-receipts',
    `${sourceSha}.json`,
  );

function readJson(fs, file, code) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return refuse(code);
  }
}

/** Sorted, symlink-refusing digest of one directory tree: path + content hash per file. */
export function hashTree(fs, root, code = 'artifact-dist-missing') {
  let top;
  try {
    top = fs.lstatSync(root);
  } catch {
    return refuse(code);
  }
  if (!top.isDirectory() || top.isSymbolicLink()) refuse(code);
  const lines = [];
  const walk = (dir) => {
    for (const name of fs.readdirSync(dir).sort()) {
      const full = path.join(dir, name);
      const st = fs.lstatSync(full);
      if (st.isSymbolicLink()) refuse('artifact-dist-symlink');
      if (st.isDirectory()) walk(full);
      else if (st.isFile())
        lines.push(
          `${path.relative(root, full)}\0${sha256(fs.readFileSync(full))}`,
        );
      else refuse('artifact-dist-special');
    }
  };
  walk(root);
  if (lines.length === 0) refuse(code);
  return { files: lines.length, sha256: sha256(lines.join('\n')) };
}

const BARE = /(?:\bfrom\s*|\bimport\s*\(\s*)'([^'./][^']*)'/g;

/** Sorted package names (scope-aware, subpath stripped) imported by the SQL harness files; node: builtins excluded. */
export function harnessSpecifiers(fs, checkout) {
  const names = new Set();
  for (const rel of SQL_HARNESS_FILES) {
    let text;
    try {
      text = fs.readFileSync(
        path.join(checkout, 'apps', 'agent-worker', 'test', rel),
        'utf8',
      );
    } catch {
      return refuse('artifact-harness-file-missing');
    }
    for (const m of text.matchAll(BARE)) {
      const spec = m[1];
      if (spec.startsWith('node:')) continue;
      const parts = spec.split('/');
      names.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
    }
  }
  return [...names].sort();
}

/** Node resolution of `<name>/package.json` directory from a package directory (pnpm sibling layout included). */
export function resolvePackageDir(fs, fromDir, name) {
  let dir = fromDir;
  for (;;) {
    const base =
      path.basename(dir) === 'node_modules'
        ? dir
        : path.join(dir, 'node_modules');
    const candidate = path.join(base, ...name.split('/'));
    if (fs.existsSync(path.join(candidate, 'package.json')))
      return fs.realpathSync(candidate);
    const parent = path.dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

/**
 * Deterministic identity of what the SQL path executes: per-package dist digests (workspace closure from the roots)
 * and the resolved transitive external runtime closure (name, version, package.json digest, install path).
 */
export function computeArtifactIdentity({
  checkout,
  sourceSha,
  fs = nodeFs,
  node = process.versions.node,
}) {
  const lockSha256 = sha256(
    fs.readFileSync(path.join(checkout, 'pnpm-lock.yaml')),
  );
  const appDir = path.join(checkout, 'apps', 'agent-worker');
  const workspace = new Map();
  const external = new Map();
  const harness = harnessSpecifiers(fs, checkout);
  // Direct harness imports resolve from the agent-worker app itself, not only through the three workspace roots.
  const queue = [...new Set([...SQL_CLOSURE_ROOTS, ...harness])].map(
    (name) => ({
      name,
      from: appDir,
    }),
  );
  const checkoutReal = fs.realpathSync(checkout);
  const pnpmRoot = fs.realpathSync(
    path.join(checkout, 'node_modules', '.pnpm'),
  );
  while (queue.length > 0) {
    const { name, from } = queue.shift();
    const dir = resolvePackageDir(fs, from, name);
    if (dir === null) refuse(`artifact-unresolved:${name}`);
    const pkg = readJson(
      fs,
      path.join(dir, 'package.json'),
      'artifact-package-json',
    );
    const isWorkspace = !dir.includes(`${path.sep}node_modules${path.sep}`);
    const key = isWorkspace
      ? `ws:${name}`
      : `ext:${name}@${pkg.version}:${dir}`;
    const seen = isWorkspace ? workspace : external;
    if (seen.has(key)) continue;
    if (isWorkspace) {
      if (!dir.startsWith(checkoutReal + path.sep))
        refuse('artifact-workspace-foreign');
      const dist = hashTree(fs, path.join(dir, 'dist'));
      seen.set(key, {
        name,
        version: pkg.version ?? null,
        distFiles: dist.files,
        distSha256: dist.sha256,
      });
    } else {
      seen.set(key, {
        name,
        version: pkg.version,
        packageJsonSha256: sha256(
          fs.readFileSync(path.join(dir, 'package.json')),
        ),
        installPath: path.relative(pnpmRoot, dir),
      });
    }
    for (const dep of Object.keys(pkg.dependencies ?? {}))
      queue.push({ name: dep, from: dir });
  }
  const sortByName = (a, b) =>
    a.name === b.name
      ? (a.version ?? '').localeCompare(b.version ?? '')
      : a.name.localeCompare(b.name);
  const identity = {
    sourceSha,
    lockSha256,
    node,
    harness,
    workspace: [...workspace.values()].sort(sortByName),
    external: [...external.values()].sort(
      (a, b) => sortByName(a, b) || a.installPath.localeCompare(b.installPath),
    ),
  };
  return { ...identity, closureSha256: sha256(JSON.stringify(identity)) };
}

/** Receipt body written by the explicit build step. */
export function makeBuildReceipt({ identity, command }) {
  return {
    schema: RECEIPT_SCHEMA,
    sourceSha: identity.sourceSha,
    lockSha256: identity.lockSha256,
    build: { ...EXPECTED_BUILD, command },
    identity,
  };
}

/** Protected owner-only regular receipt read (bytes are the only input; contents are then re-derived from disk). */
function readReceipt({ fs, file, uid }) {
  let st;
  try {
    st = fs.lstatSync(file);
  } catch {
    return refuse('artifact-receipt-missing');
  }
  if (st.isSymbolicLink() || !st.isFile())
    refuse('artifact-receipt-not-regular');
  if ((st.mode & 0o777) !== 0o600) refuse('artifact-receipt-mode');
  if (st.uid !== uid) refuse('artifact-receipt-owner');
  if (st.size > 4_194_304) refuse('artifact-receipt-size');
  return readJson(fs, file, 'artifact-receipt-malformed');
}

/**
 * Verify the executed compiled closure: receipt exists, binds this source SHA and lockfile (also equal to the
 * installed lock), records a clean frozen forced build, and the identity recomputed NOW from the actual dist trees
 * and resolved dependency closure equals the receipt byte for byte. Stale, changed or missing evidence refuses.
 */
export function verifyArtifactIdentity({
  checkout,
  sourceSha,
  uid,
  fs = nodeFs,
  node = process.versions.node,
}) {
  const receipt = readReceipt({
    fs,
    file: receiptPath(checkout, sourceSha),
    uid,
  });
  if (receipt?.schema !== RECEIPT_SCHEMA) refuse('artifact-receipt-schema');
  if (receipt.sourceSha !== sourceSha) refuse('artifact-receipt-source');
  const b = receipt.build;
  if (
    b?.clean !== true ||
    b.frozen !== true ||
    b.forced !== true ||
    !Array.isArray(b.command) ||
    b.command.length === 0
  )
    refuse('artifact-receipt-build-flags');
  if (!SHA64.test(receipt.lockSha256 ?? '')) refuse('artifact-receipt-lock');
  const lock = sha256(fs.readFileSync(path.join(checkout, 'pnpm-lock.yaml')));
  const installed = sha256(
    fs.readFileSync(path.join(checkout, 'node_modules', '.pnpm', 'lock.yaml')),
  );
  if (receipt.lockSha256 !== lock || lock !== installed)
    refuse('artifact-lock-changed');
  const now = computeArtifactIdentity({ checkout, sourceSha, fs, node });
  if (JSON.stringify(now) !== JSON.stringify(receipt.identity))
    refuse('artifact-closure-changed');
  if (now.workspace.length < SQL_CLOSURE_ROOTS.length)
    refuse('artifact-closure-incomplete');
  return Object.freeze({
    closureSha256: now.closureSha256,
    lockSha256: now.lockSha256,
    workspacePackages: now.workspace.length,
    externalPackages: now.external.length,
  });
}
