// D06 E1 real adapter set for the qualification CLI (14 T03 correction D6-AC-H01). Test-only. This module is imported
// ONLY by a direct run of story-execution-qualification.mjs; its own imports are node builtins, and every package or
// fixture module that needs an installed workspace (pg, @offscreen/db, composition, faults) is imported lazily inside
// the function that uses it, so loading this file alone connects and mutates nothing.
// The `native` member (below) is the ONLY place Temporal, kubectl and namespace adapters are loaded, lazily, and only
// after the launcher's admission steps; the SQL suite never touches it.
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { createRequire } from 'node:module';
import { URL, pathToFileURL } from 'node:url';

// Not imported from the launcher: the launcher loads this module from its own top-level await, so a static import
// back would deadlock the module graph.
class CliRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'CliRefusal';
    this.code = code;
  }
}

import { verifyArtifactIdentity } from './artifact-identity.mjs';

const PG_PIN = '8.23.0';

const git = (checkout, ...args) =>
  execFileSync('git', ['-C', checkout, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LC_ALL: 'C' },
    timeout: 15_000,
    maxBuffer: 4_194_304,
  });

/** Clean exact checkout, frozen install and actual Node/pg pins. Read-only; throws CliRefusal on any mismatch. */
export function verifyRealSource(
  { checkout, sourceSha, scope = 'sql' },
  fs = nodeFs,
) {
  let top;
  let head;
  let dirty;
  try {
    top = git(checkout, 'rev-parse', '--show-toplevel').trim();
    head = git(checkout, 'rev-parse', 'HEAD').trim();
    dirty = git(checkout, 'status', '--porcelain', '--untracked-files=all');
  } catch {
    throw new CliRefusal('source-git-unreadable');
  }
  if (fs.realpathSync(top) !== fs.realpathSync(checkout))
    throw new CliRefusal('source-checkout-root');
  if (head !== sourceSha) throw new CliRefusal('source-head-mismatch');
  if (dirty !== '') throw new CliRefusal('source-dirty');

  const lock = path.join(checkout, 'pnpm-lock.yaml');
  const installed = path.join(checkout, 'node_modules', '.pnpm', 'lock.yaml');
  const sameBytes = () => {
    try {
      return (
        Buffer.compare(fs.readFileSync(lock), fs.readFileSync(installed)) === 0
      );
    } catch {
      return false;
    }
  };
  if (!sameBytes()) throw new CliRefusal('source-install-not-frozen');

  const pinned = fs
    .readFileSync(path.join(checkout, '.node-version'), 'utf8')
    .trim();
  if (process.versions.node !== pinned)
    throw new CliRefusal('source-node-version');
  const req = createRequire(
    path.join(checkout, 'apps', 'agent-worker', 'package.json'),
  );
  const pgVersion = JSON.parse(
    fs.readFileSync(req.resolve('pg/package.json'), 'utf8'),
  ).version;
  if (pgVersion !== PG_PIN) throw new CliRefusal('source-pg-version');
  // Lockfile agreement alone does not make ignored dist current: recompute the executed closure and compare it with
  // the receipt of the explicit clean/frozen/forced build step (any mismatch, absence or staleness refuses).
  let artifacts;
  try {
    artifacts = verifyArtifactIdentity({
      checkout,
      sourceSha,
      uid: process.getuid(),
      fs,
      scope,
    });
  } catch (error) {
    throw new CliRefusal(
      typeof error?.code === 'string' ? error.code : 'artifact-identity',
    );
  }
  return {
    head,
    clean: true,
    installFrozen: true,
    node: process.versions.node,
    pg: pgVersion,
    artifacts,
  };
}

/**
 * Real adapter set. Nothing here connects until a method is called by runCli after strict admission steps; the
 * workspace imports happen at that point (and fail the run, not the import, if the install is absent).
 */
export async function createDefaultAdapters({ checkout, home }) {
  let loaded = null;
  /** One memoized load of the workspace-dependent modules; imports only, nothing connects. */
  const harness = () =>
    (loaded ??= Promise.all([
      import('@offscreen/db'),
      import('@offscreen/db/migrate'),
      import('@offscreen/story-execution/server'),
      import('drizzle-orm'),
      import('pg'),
      import('./faults.mjs'),
      import('./composition.mjs'),
    ]).then(([db, migrate, server, drizzle, , faults, composition]) => ({
      db,
      migrate,
      server,
      drizzle,
      faults,
      composition,
    })));
  return Object.freeze({
    fs: nodeFs,
    home,
    checkout,
    env: process.env,
    now: Date.now,
    setTimer: setTimeout,
    clearTimer: clearTimeout,
    migrationsFolder: path.join(checkout, 'packages', 'db', 'migrations'),
    importModule: (href) => import(href),
    preloadModules: async () => {
      await harness();
    },
    verifySource: async (input) => verifyRealSource(input),
    native: createNativeAdapters({ checkout }),
    /** Synchronous artifact-identity recheck (authority boundary: before scenarios and every Worker generation). */
    verifyArtifact: ({ checkout: dir, sourceSha, scope }) => {
      try {
        return verifyArtifactIdentity({
          checkout: dir,
          sourceSha,
          uid: process.getuid(),
          fs: nodeFs,
          scope,
        });
      } catch (error) {
        throw new CliRefusal(
          typeof error?.code === 'string' ? error.code : 'artifact-identity',
        );
      }
    },
    /** Migration-role session only; the runtime role is never connected here. */
    async makeClient(role, { connectionString }) {
      if (role !== 'migration') throw new CliRefusal('client-role');
      const { Client } = (await import('pg')).default ?? (await import('pg'));
      const client = new Client({
        connectionString,
        connectionTimeoutMillis: 5000,
        statement_timeout: 120000,
        idle_in_transaction_session_timeout: 10000,
      });
      client.on('error', () => undefined);
      await client.connect();
      return client;
    },
    applyMigrations: async (config, folder) =>
      (await harness()).migrate.applyMigrations(config, folder),
    createDatabase: async (config, onError) =>
      (await harness()).db.createDatabase(config, onError),
    createFaultController: async (opts) =>
      (await harness()).faults.createFaultController(opts),
    /** Read-only identity of the pool's actual runtime session (no privilege beyond the fixed runtime grants). */
    readRuntimeIdentity: async (db) => {
      const { server, drizzle } = await harness();
      const { diagnosticPolicy } = server;
      const { sql } = drizzle;
      return db.transaction(diagnosticPolicy, async (tx) => {
        const res =
          await tx.execute(sql`SELECT current_database() AS "database", current_user AS "user",
          (SELECT oid::int FROM pg_database WHERE datname = current_database()) AS "databaseOid",
          (SELECT oid::int FROM pg_roles WHERE rolname = current_user) AS "runtimeRoleOid",
          host(inet_server_addr()) AS "host", inet_server_port() AS "port",
          current_setting('server_version_num')::int AS "serverVersion",
          extract(epoch FROM pg_postmaster_start_time())::text AS "postmasterStart"`);
        return (res.rows ?? res)[0];
      });
    },
    composeFixture: async (input) =>
      (await harness()).composition.composeFixture(input),
    createScenarioContext: async (input) =>
      (await harness()).composition.createScenarioContext(input),
  });
}

/**
 * Real native adapter set (D6-N03). Nothing here runs until the launcher calls a member after strict admission:
 * every workspace/infra import is lazy. Namespace creation, Temporal connections and the Worker host are created only
 * through these members, with the launcher's admitted explicit-kubeconfig runner.
 */
export function createNativeAdapters({ checkout }) {
  const dist = (name) =>
    import(
      new URL(`../../dist/workloads/narrative/${name}`, import.meta.url).href
    );
  const infra = (rel) =>
    import(
      pathToFileURL(path.join(checkout, 'infra', 'platform', ...rel.split('/')))
        .href
    );
  return Object.freeze({
    // The admission needs these synchronously: they are bound by `load()` before admitTarget is called.
    async load() {
      const [
        commands,
        namespaces,
        runtime,
        client,
        proofBundle,
        host,
        bundle,
        counter,
      ] = await Promise.all([
        infra('common/commands.mjs'),
        infra('temporal/namespaces.mjs'),
        import('@offscreen/temporal-runtime'),
        import('@offscreen/temporal-runtime/client'),
        import('./native-proof-bundle.mjs'),
        dist('host.js'),
        dist('build-bundle.js'),
        import('./transport-counter.mjs'),
      ]);
      return Object.freeze({
        baseRun: commands.runPlatformCommand,
        assertPlatformTarget: commands.assertPlatformTarget,
        createNamespace: namespaces.createQualificationNamespace,
        assertNamespace: namespaces.assertQualificationNamespaceAdmission,
        createClientConnection: client.createClientConnection,
        openTemporalHost: runtime.openTemporalHost,
        hostApi: Object.freeze({
          startNormalGeneration: host.startNormalGeneration,
        }),
        buildBundle: async ({ repoRoot, sourceSha }) => {
          const built = await bundle.buildNormalBundle({ repoRoot, sourceSha });
          return bundle.verifyNormalBundle({ repoRoot, sourceSha, built });
        },
        createProofGenerationDeps: proofBundle.createProofGenerationDeps,
        createTransportCounter: counter.createTransportCounter,
      });
    },
  });
}
