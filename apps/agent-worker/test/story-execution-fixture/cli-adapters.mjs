// D06 E1 real adapter set for the qualification CLI (14 T03 correction D6-AC-H01). Test-only. This module is imported
// ONLY by a direct run of story-execution-qualification.mjs; its own imports are node builtins, and every package or
// fixture module that needs an installed workspace (pg, @offscreen/db, composition, faults) is imported lazily inside
// the function that uses it, so loading this file alone connects and mutates nothing.
// SQL path only: there is deliberately no Temporal, kubectl or native adapter here.
import { execFileSync } from 'node:child_process';
import { Buffer } from 'node:buffer';
import * as nodeFs from 'node:fs';
import * as path from 'node:path';
import process from 'node:process';
import { clearTimeout, setTimeout } from 'node:timers';
import { createRequire } from 'node:module';

// Not imported from the launcher: the launcher loads this module from its own top-level await, so a static import
// back would deadlock the module graph.
class CliRefusal extends Error {
  constructor(code) {
    super(code);
    this.name = 'CliRefusal';
    this.code = code;
  }
}

const PG_PIN = '8.23.0';

const git = (checkout, ...args) =>
  execFileSync('git', ['-C', checkout, ...args], {
    encoding: 'utf8',
    env: { PATH: process.env.PATH, HOME: process.env.HOME, LC_ALL: 'C' },
    timeout: 15_000,
    maxBuffer: 4_194_304,
  });

/** Clean exact checkout, frozen install and actual Node/pg pins. Read-only; throws CliRefusal on any mismatch. */
export function verifyRealSource({ checkout, sourceSha }, fs = nodeFs) {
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
  return {
    head,
    clean: true,
    installFrozen: true,
    node: process.versions.node,
    pg: pgVersion,
  };
}

/**
 * Real adapter set. Nothing here connects until a method is called by runCli after strict admission steps; the
 * workspace imports happen at that point (and fail the run, not the import, if the install is absent).
 */
export async function createDefaultAdapters({ checkout, home }) {
  const readUrl = (file) => String(nodeFs.readFileSync(file, 'utf8')).trim();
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
    verifySource: async (input) => verifyRealSource(input),
    /** Migration-role session only; the runtime role is never connected here. */
    async makeClient(role, manifest) {
      if (role !== 'migration') throw new CliRefusal('client-role');
      const { Client } = (await import('pg')).default ?? (await import('pg'));
      const client = new Client({
        connectionString: readUrl(manifest.postgres.migrationUrlFile),
        connectionTimeoutMillis: 5000,
        statement_timeout: 120000,
        idle_in_transaction_session_timeout: 10000,
      });
      client.on('error', () => undefined);
      await client.connect();
      return client;
    },
    applyMigrations: async (config, folder) =>
      (await import('@offscreen/db/migrate')).applyMigrations(config, folder),
    createDatabase: async (config, onError) =>
      (await import('@offscreen/db')).createDatabase(config, onError),
    createFaultController: async (opts) =>
      (await import('./faults.mjs')).createFaultController(opts),
    composeFixture: async (input) =>
      (await import('./composition.mjs')).composeFixture(input),
    createScenarioContext: async (input) =>
      (await import('./composition.mjs')).createScenarioContext(input),
  });
}
