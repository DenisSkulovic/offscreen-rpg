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
/** Distinct discriminator: a SQL receipt can never authorize native execution (and vice versa). */
export const NATIVE_RECEIPT_SCHEMA = 'story-execution-build-receipt.native.v1';
export const SCOPES = Object.freeze(['sql', 'native']);
const schemaOf = (scope) =>
  scope === 'native' ? NATIVE_RECEIPT_SCHEMA : RECEIPT_SCHEMA;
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
/**
 * NATIVE executable closure (superset of the SQL one): the agent-worker app's own compiled dist (relay, transport,
 * host, bundle builder), the Temporal runtime package, and the native scenario modules, counter, proof-bundle helper
 * and the N02 start boundary. `proof-workflow.mjs` is Workflow bundle input, never loaded in this process.
 */
export const NATIVE_CLOSURE_ROOTS = Object.freeze([
  ...SQL_CLOSURE_ROOTS,
  '@offscreen/temporal-runtime',
]);
export const NATIVE_HARNESS_FILES = Object.freeze([
  ...SQL_HARNESS_FILES,
  ...[
    'native-suite',
    'native-transport',
    'native-recovery',
    'native-joint',
    'native-proof-bundle',
    'native-admission',
    'transport-counter',
    'start-boundary',
  ].map((n) => `story-execution-fixture/${n}.mjs`),
]);
/** Run-time generated bundle output directories under the app dist (rebuilt and verified by the launcher itself). */
export const GENERATED_APP_DIST = Object.freeze([
  'story-execution-fixture',
  'story-execution-proof',
]);
export const closureRootsOf = (scope) =>
  scope === 'native' ? NATIVE_CLOSURE_ROOTS : SQL_CLOSURE_ROOTS;
export const harnessFilesOf = (scope) =>
  scope === 'native' ? NATIVE_HARNESS_FILES : SQL_HARNESS_FILES;
export const receiptFileFor = (scope, sourceSha) =>
  scope === 'native' ? `native-${sourceSha}.json` : `${sourceSha}.json`;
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

export const receiptPath = (checkout, sourceSha, scope = 'sql') =>
  path.join(
    checkout,
    '.offscreen',
    'qualification',
    'build-receipts',
    receiptFileFor(scope, sourceSha),
  );

function readJson(fs, file, code) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return refuse(code);
  }
}

/** Sorted, symlink-refusing digest of one directory tree: path + content hash per file. */
export function hashTree(
  fs,
  root,
  code = 'artifact-dist-missing',
  skipTop = [],
) {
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
      if (dir === root && skipTop.includes(name)) continue;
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
export function harnessSpecifiers(fs, checkout, scope = 'sql') {
  const names = new Set();
  for (const rel of harnessFilesOf(scope)) {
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
  scope = 'sql',
}) {
  if (!SCOPES.includes(scope)) refuse('artifact-scope');
  const lockSha256 = sha256(
    fs.readFileSync(path.join(checkout, 'pnpm-lock.yaml')),
  );
  const appDir = path.join(checkout, 'apps', 'agent-worker');
  const workspace = new Map();
  const external = new Map();
  const harness = harnessSpecifiers(fs, checkout, scope);
  // Direct harness imports resolve from the agent-worker app itself, not only through the three workspace roots.
  const queue = [...new Set([...closureRootsOf(scope), ...harness])].map(
    (name) => ({
      name,
      from: appDir,
    }),
  );
  // Native only: the app's OWN compiled dist (relay, transport, reconcile, host, bundle builder) is executed too.
  let app = null;
  if (scope === 'native') {
    const appPkg = readJson(
      fs,
      path.join(appDir, 'package.json'),
      'artifact-package-json',
    );
    // The workflow bundles the launcher itself builds and verifies at run time (own receipt, in-memory build record)
    // live under dist/; they are generated evidence, not the executed compiled closure, so they are excluded.
    const dist = hashTree(
      fs,
      path.join(appDir, 'dist'),
      'artifact-dist-missing',
      GENERATED_APP_DIST,
    );
    app = {
      name: appPkg.name,
      version: appPkg.version ?? null,
      distFiles: dist.files,
      distSha256: dist.sha256,
    };
  }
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
    scope,
    sourceSha,
    lockSha256,
    node,
    harness,
    ...(app === null ? {} : { app }),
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
    schema: schemaOf(identity.scope),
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
  scope = 'sql',
}) {
  if (!SCOPES.includes(scope)) refuse('artifact-scope');
  const receipt = readReceipt({
    fs,
    file: receiptPath(checkout, sourceSha, scope),
    uid,
  });
  // The schema discriminates the scope: a SQL receipt never satisfies a native verification, nor the reverse.
  if (receipt?.schema !== schemaOf(scope)) refuse('artifact-receipt-schema');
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
  if ((receipt.identity?.scope ?? 'sql') !== scope)
    refuse('artifact-receipt-scope');
  const now = computeArtifactIdentity({ checkout, sourceSha, fs, node, scope });
  if (JSON.stringify(now) !== JSON.stringify(receipt.identity))
    refuse('artifact-closure-changed');
  if (now.workspace.length < closureRootsOf(scope).length)
    refuse('artifact-closure-incomplete');
  return Object.freeze({
    closureSha256: now.closureSha256,
    lockSha256: now.lockSha256,
    workspacePackages: now.workspace.length,
    externalPackages: now.external.length,
  });
}
