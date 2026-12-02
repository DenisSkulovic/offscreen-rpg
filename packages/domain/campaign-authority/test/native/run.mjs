// D04-E1-16.T02 native group runner (test-harness only; NOT RUN against a database).
// Runs only when invoked directly as `node run.mjs --manifest <abs> --group admission|publication|custody`.
// Importing this module (node --test, CI) performs no action. No environment URL, no generic URL flag,
// no default group, no reset or broad cleanup.
import { realpathSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import {
  applySelectedHistory, installFixtureDdl, SetupRefusalError,
} from './database.mjs';
import { GROUPS, leaseStillHeld, loadManifest, openGuardedTarget } from './target.mjs';

export const MAX_MANAGED_CONNECTIONS = 4; // plus the one diagnostic lease connection
export const SCHEDULE_MS = 30_000;
export const GROUP_MS = 20 * 60_000;
// Static allowlist of fixed group modules (owned by Changes 18-20); never derived from input.
export const SCENARIO_MODULES = Object.freeze({
  admission: './admission.mjs',
  publication: './publication.mjs',
  custody: './custody.mjs',
});
const MIGRATIONS_FOLDER = fileURLToPath(new URL('../../../../foundation/db/migrations', import.meta.url));

export class RunnerRefusal extends Error {
  constructor(code, detail) {
    super(detail ? `native run refused: ${code} (${detail})` : `native run refused: ${code}`);
    this.name = 'RunnerRefusal';
    this.code = code;
  }
}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if ((flag !== '--manifest' && flag !== '--group') || value === undefined || value.startsWith('--')) {
      throw new RunnerRefusal('usage', 'only --manifest <absolute file> --group <group> are accepted');
    }
    const key = flag.slice(2);
    if (Object.hasOwn(out, key)) throw new RunnerRefusal('usage', `duplicate ${flag}`);
    out[key] = value;
  }
  if (out.manifest === undefined || out.group === undefined) throw new RunnerRefusal('usage', '--manifest and --group are required');
  if (!GROUPS.includes(out.group) || !Object.hasOwn(SCENARIO_MODULES, out.group)) throw new RunnerRefusal('usage', 'group not allowlisted');
  return out;
}

async function loadScenarioModule(group, importer) {
  const specifier = SCENARIO_MODULES[group];
  let mod;
  try {
    mod = await importer(new URL(specifier, import.meta.url).href);
  } catch (error) {
    if (error && error.code === 'ERR_MODULE_NOT_FOUND') throw new RunnerRefusal('missing-scenario-module', `${specifier}; native NOT RUN`);
    throw new RunnerRefusal('scenario-module-unloadable', specifier);
  }
  const list = mod && mod.scenarios;
  if (!Array.isArray(list) || list.length === 0) throw new RunnerRefusal('missing-scenario-module', `${specifier} exports no scenarios; native NOT RUN`);
  const ids = new Set();
  const owners = new Set();
  for (const s of list) {
    if (!s || typeof s.id !== 'string' || typeof s.owner !== 'string' || typeof s.run !== 'function') throw new RunnerRefusal('bad-scenario', 'shape');
    if (ids.has(s.id) || owners.has(s.owner)) throw new RunnerRefusal('bad-scenario', 'scenario ids and owners must be distinct');
    ids.add(s.id);
    owners.add(s.owner);
  }
  return list;
}

const SAFE_KEY = /^(?!.*(url|secret|password|prompt|token|credential)).{1,64}$/i;
function sanitize(value, depth = 0) {
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'string') return /^[0-9a-f]{64}$/.test(value) || /^[A-Za-z0-9._:-]{1,64}$/.test(value) ? value : '[omitted]';
  if (depth > 6 || value === null || typeof value !== 'object') return null;
  if (Array.isArray(value)) return value.slice(0, 64).map((v) => sanitize(v, depth + 1));
  const out = {};
  for (const [k, v] of Object.entries(value).slice(0, 64)) if (SAFE_KEY.test(k)) out[k] = sanitize(v, depth + 1);
  return out;
}

function withTimeout(promise, ms, label) {
  let timer;
  const limit = new Promise((_, reject) => { timer = setTimeout(() => reject(new RunnerRefusal('timeout', label)), ms); });
  return Promise.race([promise, limit]).finally(() => clearTimeout(timer));
}

// deps are for source-level tests only; defaults are the actual implementations.
export async function runGroup({ manifestPath, group }, deps = {}) {
  const owned = []; // every owned pool/child/lease, closed in finally (reverse order)
  const track = (resource) => { owned.push(resource); return resource; };
  let guarded;
  let receipt = { group, complete: false };
  const failures = [];
  try {
    const scenarios = await loadScenarioModule(group, deps.importModule ?? ((href) => import(href)));
    const manifest = loadManifest(manifestPath);
    if (manifest.group !== group) throw new RunnerRefusal('usage', 'manifest group differs from --group');
    let parts;
    const connect = deps.connect ?? (async (p) => {
      const pg = (await import('pg')).default;
      const client = new pg.Client(p);
      client.on('error', () => { /* surfaced by the next guarded query */ });
      await client.connect();
      return client;
    });
    guarded = await openGuardedTarget(manifest, {
      group,
      connect: async (p) => { parts = p; return connect(p); },
    });
    const target = { ...guarded, manifest }; // owned wrapper; lease/ownership stay with `guarded`
    const config = {
      connectionString: `postgres://${encodeURIComponent(parts.user)}:${encodeURIComponent(parts.password)}@${parts.host}:${parts.port}/${parts.database}`,
      max: 1, connectionTimeoutMillis: 5000, statement_timeout: SCHEDULE_MS, idle_in_transaction_session_timeout: 10_000, idleTimeoutMillis: 30_000,
    };
    const setup = await applySelectedHistory(config, target, group, MIGRATIONS_FOLDER, deps.database ?? {});
    if (!setup || setup.complete !== true) throw new RunnerRefusal('missing-setup-receipt');
    const fixture = await installFixtureDdl(target, group, setup);
    receipt = {
      group, complete: false, sourceSha: manifest.sourceSha, buildHash: manifest.buildHash,
      setup: sanitize(setup), fixture: sanitize(fixture), scenarios: [],
    };
    let connections = 0;
    const deadline = Date.now() + GROUP_MS;
    for (const s of scenarios) {
      const entry = { id: s.id, status: 'omitted' };
      receipt.scenarios.push(entry);
    }
    for (let i = 0; i < scenarios.length; i += 1) {
      const s = scenarios[i];
      const entry = receipt.scenarios[i];
      if (failures.length > 0) break; // remaining scenarios stay omitted => nonzero
      const remaining = deadline - Date.now();
      if (remaining <= 0) { failures.push('group-timeout'); break; }
      const started = Date.now();
      try {
        await leaseStillHeld(guarded.client);
        const context = Object.freeze({
          group, owner: s.owner, manifest, setupReceipt: setup, lease: guarded.lease, diagnostic: guarded.client,
          limits: Object.freeze({ maxManagedConnections: MAX_MANAGED_CONNECTIONS, scheduleMs: SCHEDULE_MS }),
          track,
          reserveConnections(n) {
            if (!Number.isInteger(n) || n < 1 || connections + n > MAX_MANAGED_CONNECTIONS) throw new RunnerRefusal('connection-budget');
            connections += n;
          },
          releaseConnections(n) { connections = Math.max(0, connections - n); },
        });
        const result = await withTimeout(Promise.resolve(s.run(context)), Math.min(SCHEDULE_MS, remaining), s.id);
        await leaseStillHeld(guarded.client);
        entry.status = 'passed';
        entry.result = sanitize(result);
      } catch (error) {
        entry.status = 'failed';
        entry.category = error instanceof RunnerRefusal || error instanceof SetupRefusalError ? error.code : 'scenario-error';
        failures.push(s.id);
      }
      entry.ms = Date.now() - started;
    }
    receipt.complete = failures.length === 0 && receipt.scenarios.every((e) => e.status === 'passed');
  } catch (error) {
    const typed = error instanceof RunnerRefusal || error instanceof SetupRefusalError || error?.name === 'TargetGuardError';
    receipt = { ...receipt, complete: false, refused: typed && typeof error.code === 'string' ? error.code : 'error' };
    if (typed) receipt.message = error.message.slice(0, 200); // typed messages are fixed text, no URL/secret
    if (error instanceof RunnerRefusal && error.code === 'missing-scenario-module') receipt.nativeStatus = 'NOT RUN';
  } finally {
    for (const resource of owned.reverse()) {
      for (const method of ['end', 'close', 'kill', 'release']) {
        if (typeof resource?.[method] === 'function') { try { await resource[method](); } catch { /* best effort, owned only */ } break; }
      }
    }
    if (guarded) { try { await guarded.release(); } catch { receipt.complete = false; } }
  }
  return receipt;
}

export async function main(argv, deps = {}) {
  let args;
  try {
    args = parseArgs(argv);
  } catch (error) {
    process.stderr.write(`${error.message}\n`);
    return 2;
  }
  const receipt = await runGroup({ manifestPath: args.manifest, group: args.group }, deps);
  process.stdout.write(`${JSON.stringify(sanitize(receipt))}\n`);
  return receipt.complete === true ? 0 : 1;
}

function invokedDirectly() {
  try {
    return Boolean(process.argv[1]) && realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
}

if (invokedDirectly()) {
  main(process.argv.slice(2)).then((code) => { process.exitCode = code; });
}
