/**
 * Read-only shutdown/evidence watcher for the WR-E1-06 native campaign.
 *
 *   node apps/agent-worker/test/qualification-watch.mjs --instance dev-N --run-id UUID \
 *        --authorize-live worker-runtime-e1
 *
 * Start it in its own terminal after the `initial` stage created the run journal and
 * BEFORE the first owner activation; leave it running until after `finalize`. It only
 * reads: one `kubectl get --raw` pod watch (bounded) and one `kubectl logs -f` per
 * observed pod UID. It never starts, stops, scales, patches, deletes or execs anything,
 * so the owner park/stop commands stay the only mutators and no finalizer or
 * deletion-blocking trick is involved. Evidence is appended to the private 0600 run
 * directory (`watch.jsonl`, `logs-<pod-uid>.log`) and is the primary source for the
 * shutdown predicates once a Pod has disappeared. Importing this module has no side
 * effects; every process seam is injectable.
 */

import * as nodeFs from 'node:fs';
import { spawn as nodeSpawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

export const AUTHORIZATION_TOKEN = 'worker-runtime-e1';
export const CONTEXT = 'kind-offscreen-dev';
export const WATCH_SECONDS = 1500;
export const MAX_LOG_BYTES = 4 * 1024 * 1024;
export const MAX_LINE_BYTES = 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const POD_NAME = /^[a-z0-9]([-a-z0-9.]{0,251}[a-z0-9])?$/;

export class WatchError extends Error {
  constructor(code) { super(code); this.name = 'WatchError'; this.code = code; }
}

export function parseArgs(argv) {
  const flags = ['instance', 'run-id', 'authorize-live'];
  if (!Array.isArray(argv) || argv.length !== 6) throw new WatchError('args-invalid');
  const got = {};
  for (let i = 0; i < argv.length; i += 2) {
    const name = String(argv[i]).startsWith('--') ? argv[i].slice(2) : null;
    if (!flags.includes(name) || Object.hasOwn(got, name) || typeof argv[i + 1] !== 'string' || argv[i + 1].startsWith('--')) throw new WatchError('args-invalid');
    got[name] = argv[i + 1];
  }
  if (got['authorize-live'] !== AUTHORIZATION_TOKEN) throw new WatchError('authorization-refused');
  if (!/^dev-[1-9][0-9]*$/.test(got.instance) || !UUID.test(got['run-id'])) throw new WatchError('args-invalid');
  return Object.freeze({ instance: got.instance, runId: got['run-id'] });
}

/** Compact, bounded record of one pod watch event. No env, no spec beyond identity and status. */
export function summarizePodEvent(event, at) {
  const pod = event?.object;
  const uid = pod?.metadata?.uid;
  if (typeof uid !== 'string' || !UUID.test(uid) || typeof pod.metadata?.name !== 'string' || !POD_NAME.test(pod.metadata.name)) return null;
  const cs = pod.status?.containerStatuses?.[0];
  const t = cs?.state?.terminated ?? null;
  const last = cs?.lastState?.terminated ?? null;
  const term = (x) => (x ? { exitCode: x.exitCode ?? null, signal: x.signal ?? null, reason: x.reason ?? null, startedAt: x.startedAt ?? null, finishedAt: x.finishedAt ?? null } : null);
  return {
    at, type: String(event.type), uid, name: pod.metadata.name, node: pod.spec?.nodeName ?? null, phase: pod.status?.phase ?? null,
    deletionTimestamp: pod.metadata.deletionTimestamp ?? null,
    deletionGracePeriodSeconds: pod.metadata.deletionGracePeriodSeconds ?? null,
    ready: (pod.status?.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True') && cs?.ready === true,
    running: cs?.state?.running !== undefined, containerId: String(cs?.containerID ?? '').replace(/^[a-z]+:\/\//, '') || null,
    restartCount: cs?.restartCount ?? null, terminated: term(t), lastTerminated: term(last),
  };
}

/**
 * @param {{ instance: string, runId: string }} args
 * @param {{ repoRoot?: string, spawn?: Function, fs?: object, now?: () => string, onRecord?: (r: object) => void, signal?: AbortSignal }} [deps]
 * @returns {Promise<{ records: number, followers: number, exit: number | null }>}
 */
export async function runWatcher(args, deps = {}) {
  const repoRoot = resolve(deps.repoRoot ?? join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..'));
  const fsx = deps.fs ?? nodeFs;
  const spawn = deps.spawn ?? nodeSpawn;
  const now = deps.now ?? (() => new Date().toISOString());
  const runDir = join(repoRoot, '.offscreen', 'qualification', args.runId);
  if (!fsx.existsSync(join(runDir, 'journal.jsonl'))) throw new WatchError('journal-missing');
  const namespace = `offscreen-${args.instance}`;
  const env = { PATH: process.env.PATH, HOME: process.env.HOME, KUBECONFIG: process.env.KUBECONFIG };
  const watchFile = join(runDir, 'watch.jsonl');
  const append = (file, text) => { fsx.appendFileSync(file, text, { mode: 0o600 }); fsx.chmodSync(file, 0o600); };
  const followers = new Map();
  let records = 0;
  let buffer = '';

  const follow = (uid, name) => {
    if (followers.has(uid)) return;
    const file = join(runDir, `logs-${uid}.log`);
    let size = 0;
    const child = spawn('kubectl', ['--context', CONTEXT, '-n', namespace, 'logs', '-f', name, '-c', 'agent-worker'], { stdio: ['ignore', 'pipe', 'ignore'], shell: false, env });
    followers.set(uid, child);
    child.stdout?.on('data', (d) => {
      if (size + d.length > MAX_LOG_BYTES) return; // bounded; truncation is visible as a missing stopped event
      size += d.length;
      append(file, d.toString('utf8'));
    });
    child.on?.('error', () => undefined);
  };

  return new Promise((done) => {
    const child = spawn('kubectl', ['--context', CONTEXT, 'get', '--raw',
      `/api/v1/namespaces/${namespace}/pods?watch=1&labelSelector=app%3Dagent-worker&timeoutSeconds=${WATCH_SECONDS}`],
    { stdio: ['ignore', 'pipe', 'ignore'], shell: false, env });
    const finish = (exit) => {
      for (const f of followers.values()) { try { f.kill('SIGTERM'); } catch { /* gone */ } }
      done({ records, followers: followers.size, exit });
    };
    child.stdout?.on('data', (d) => {
      buffer += d.toString('utf8');
      if (buffer.length > MAX_LINE_BYTES * 4 && !buffer.includes('\n')) { buffer = ''; return; }
      let nl;
      while ((nl = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, nl);
        buffer = buffer.slice(nl + 1);
        if (line.length === 0 || line.length > MAX_LINE_BYTES) continue;
        let parsed;
        try { parsed = JSON.parse(line); } catch { continue; }
        const rec = summarizePodEvent(parsed, now());
        if (!rec) continue;
        append(watchFile, `${JSON.stringify(rec)}\n`);
        records += 1;
        deps.onRecord?.(rec);
        if (rec.phase === 'Running' && !rec.deletionTimestamp) follow(rec.uid, rec.name);
      }
    });
    child.on?.('error', () => finish(null));
    child.on?.('close', (code) => finish(code));
    deps.signal?.addEventListener?.('abort', () => { try { child.kill('SIGTERM'); } catch { /* gone */ } });
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  let args;
  try { args = parseArgs(process.argv.slice(2)); } catch (e) { process.stdout.write(`${JSON.stringify({ refused: e.code ?? 'error' })}\n`); process.exit(2); }
  const abort = new AbortController();
  process.on('SIGINT', () => abort.abort());
  process.on('SIGTERM', () => abort.abort());
  runWatcher(args, { signal: abort.signal, onRecord: (r) => process.stdout.write(`${JSON.stringify({ pod: r.uid, phase: r.phase, ready: r.ready, deleting: r.deletionTimestamp !== null })}\n`) })
    .then((r) => { process.stdout.write(`${JSON.stringify({ watcher: 'stopped', ...r })}\n`); process.exit(0); }, (e) => { process.stdout.write(`${JSON.stringify({ refused: e.code ?? 'error' })}\n`); process.exit(1); });
}
