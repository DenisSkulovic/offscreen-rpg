#!/usr/bin/env node
/**
 * Native edge probe transport (NEXT-E1-20 T07, B2).
 *
 * One reusable synchronous `probe({target, method, path, headers})` for the edge-transition engine. It
 * resolves a fixed target (Gateway Service, or an actual verified ready API/web Pod in lab-edge) with
 * injected read-only kubectl calls, then runs a bounded Node child helper (this file with `--helper`).
 * The helper owns exactly one asynchronous `kubectl port-forward` child on loopback with an ephemeral local
 * port (`:REMOTE_PORT`), waits for readiness from that exact child, performs one native HTTP GET (no
 * redirect following, absolute deadline, no cookies/bearer/arbitrary URL), returns status and the relevant
 * response headers (duplicate marker/protocol headers refuse), and closes only its own child in `finally`
 * and verifies it settled. No kill-by-name, no port sweep, no persistent forward. Any failure throws a
 * sanitized error so the engine's data-plane evaluation refuses.
 */
import { spawn, spawnSync } from 'node:child_process';
import { request as httpRequest } from 'node:http';
import { fileURLToPath } from 'node:url';

export const PROBE_CONTEXT = 'kind-offscreen-release';
export const PROBE_MARKER_HEADER = 'x-offscreen-edge-route';
export const PROBE_MARKER_VALUE = 'game-api-e1';
export const PROBE_PROTOCOL_HEADER = 'x-offscreen-web-protocol';
export const PROBE_PROTOCOL_VALUE = '1';

/**
 * The ONLY credentials the probe may ever send: fixed, nonsecret, deliberately invalid synthetic values used to prove
 * that invalid credentials neither authorize nor leak. No real cookie, bearer token or caller-supplied value exists.
 */
export const SYNTHETIC_PROBE_COOKIE = 'offscreen-synthetic-invalid-cookie-0000';
export const SYNTHETIC_PROBE_TAG = 'v1.player.synthetic0nsecret0000';
export const SYNTHETIC_SSE_PATH = `/api/web/v1/stories/00000000-0000-4000-8000-000000000002/updates?ownerTag=${encodeURIComponent(SYNTHETIC_PROBE_TAG)}`;
/** Exact fixed paths; anything else is refused before any process starts. */
export const PROBE_PATHS = Object.freeze([
  '/api/terminal-auth/pairings/00000000-0000-4000-8000-000000000001/consent',
  '/api/web/v1/me',
  '/api/edge-barrier-unknown',
  '/api/terminal-authx',
  '/api/web/v1x',
  // Web serving controls (fixed; no query, no arbitrary path).
  '/sign-in',
  '/healthz/ready',
  '/stories',
  // Fixed synthetic SSE URL (invalid synthetic owner tag only).
  SYNTHETIC_SSE_PATH,
]);

const POD_NAME = /^[a-z0-9]([a-z0-9.-]{0,251}[a-z0-9])?$/;
const TARGETS = Object.freeze({
  edge: { namespace: 'gateway-system', service: 'lab-gateway-traefik', port: 80 },
  'direct-api': { namespace: 'lab-edge', service: 'game-api', port: 3001 },
  'direct-web': { namespace: 'lab-edge', service: 'game-web', port: 3000 },
});
const REQUEST_HEADERS = Object.freeze({
  [PROBE_MARKER_HEADER]: PROBE_MARKER_VALUE,
  [PROBE_PROTOCOL_HEADER]: PROBE_PROTOCOL_VALUE,
  cookie: SYNTHETIC_PROBE_COOKIE,
  'x-offscreen-owner': SYNTHETIC_PROBE_TAG,
});
const RELEVANT_RESPONSE_HEADERS = Object.freeze([PROBE_MARKER_HEADER, PROBE_PROTOCOL_HEADER]);

export const DEFAULT_DEADLINE_MS = 15_000;
const SETTLE_TERM_MS = 3_000;
const SETTLE_KILL_MS = 2_000;
const CAPTURE_LIMIT = 4096;
const HELPER_STDOUT_LIMIT = 8192;

/** Sanitized, bounded error text: never echoes raw child/HTTP output, URLs, headers or paths. */
const probeError = (code) => Object.assign(new Error(`edge probe transport: ${code}`), { edgeProbe: true });

/**
 * Validate a probe request against the fixed target/path/header set.
 * @returns {{target: string, path: string, headers: Record<string,string>}}
 */
export function validateProbeRequest(req) {
  if (!req || typeof req !== 'object') throw probeError('request invalid');
  if (req.method !== undefined && req.method !== 'GET') throw probeError('method not allowed');
  if (!Object.hasOwn(TARGETS, req.target)) throw probeError('target not allowed');
  if (typeof req.path !== 'string' || !PROBE_PATHS.includes(req.path)) throw probeError('path not allowed');
  const headers = {};
  for (const [name, value] of Object.entries(req.headers ?? {})) {
    const key = String(name).toLowerCase();
    if (REQUEST_HEADERS[key] === undefined || value !== REQUEST_HEADERS[key] || key in headers) throw probeError('request header not allowed');
    headers[key] = value;
  }
  return { target: req.target, path: req.path, headers };
}

function readJson(run, args) {
  let res;
  try {
    res = run('kubectl', ['--context', PROBE_CONTEXT, ...args, '-o', 'json']);
  } catch {
    throw probeError('target resolution failed');
  }
  if (!res || res.ok !== true || res.status !== 0) throw probeError('target resolution failed');
  try {
    const value = JSON.parse(String(res.stdout ?? ''));
    if (!value || typeof value !== 'object') throw new Error('x');
    return value;
  } catch {
    throw probeError('target resolution unreadable');
  }
}

/** Actual verified ready Pod: selector match, Running, not terminating, Ready, every container ready. */
export function selectReadyPod(run, service) {
  const svc = readJson(run, ['-n', 'lab-edge', 'get', 'service', service]);
  const selector = svc.spec?.selector;
  if (!selector || typeof selector !== 'object' || Object.keys(selector).length === 0) throw probeError('service selector missing');
  const arg = Object.entries(selector).map(([k, v]) => `${k}=${v}`).join(',');
  const pods = readJson(run, ['-n', 'lab-edge', 'get', 'pods', '-l', arg]);
  const ready = (pods.items ?? [])
    .filter((p) => {
      const labels = p.metadata?.labels ?? {};
      const containers = p.status?.containerStatuses ?? [];
      return POD_NAME.test(p.metadata?.name ?? '')
        && p.metadata?.namespace === 'lab-edge'
        && typeof p.metadata?.uid === 'string' && p.metadata.uid !== ''
        && !p.metadata.deletionTimestamp
        && p.status?.phase === 'Running'
        && (p.status.conditions ?? []).some((c) => c.type === 'Ready' && c.status === 'True')
        && containers.length > 0 && containers.every((c) => c.ready === true)
        && Object.entries(selector).every(([k, v]) => labels[k] === v);
    })
    .map((p) => p.metadata.name)
    .sort();
  if (ready.length === 0) throw probeError('no ready pod');
  return ready[0];
}

/** Resolve the fixed forward target for a validated request. */
export function resolveForwardSpec(run, request) {
  const t = TARGETS[request.target];
  const resource = request.target === 'edge' ? `svc/${t.service}` : `pod/${selectReadyPod(run, t.service)}`;
  return { target: request.target, namespace: t.namespace, resource, port: t.port, path: request.path, headers: request.headers };
}

/** Helper-side re-validation: the spec may only be one of the fixed shapes. */
export function validateForwardSpec(spec) {
  const request = validateProbeRequest({ target: spec?.target, method: 'GET', path: spec?.path, headers: spec?.headers });
  const t = TARGETS[request.target];
  const okResource = request.target === 'edge'
    ? spec.resource === `svc/${t.service}`
    : typeof spec.resource === 'string' && spec.resource.startsWith('pod/') && POD_NAME.test(spec.resource.slice(4));
  if (spec.namespace !== t.namespace || spec.port !== t.port || !okResource) throw probeError('forward target not allowed');
  return { ...request, namespace: t.namespace, resource: spec.resource, port: t.port };
}

/** Default native HTTP GET: loopback only, no redirects followed, headers only, body discarded. */
function nativeHttpGet({ port, path, headers, timeoutMs }) {
  return new Promise((resolve, reject) => {
    const req = httpRequest({ host: '127.0.0.1', port, path, method: 'GET', headers: { ...headers, connection: 'close' }, agent: false, timeout: timeoutMs }, (res) => {
      const out = { status: res.statusCode, rawHeaders: res.rawHeaders.slice(0, 200) };
      res.destroy();
      resolve(out);
    });
    req.on('timeout', () => req.destroy(new Error('timeout')));
    req.on('error', reject);
    req.end();
  });
}

function relevantHeaders(rawHeaders) {
  const counts = {};
  const headers = {};
  for (let i = 0; i + 1 < (rawHeaders?.length ?? 0); i += 2) {
    const name = String(rawHeaders[i]).toLowerCase();
    if (!RELEVANT_RESPONSE_HEADERS.includes(name)) continue;
    counts[name] = (counts[name] ?? 0) + 1;
    if (counts[name] > 1) throw probeError('duplicate marker or protocol header');
    headers[name] = String(rawHeaders[i + 1]).slice(0, 64);
  }
  return { headers, headerCounts: counts };
}

const waitFor = (child, ms, timers) => new Promise((resolve) => {
  if (child.exitCode != null || child.signalCode != null) return resolve(true);
  const timer = timers.setTimeout(() => resolve(false), ms);
  child.once('exit', () => { timers.clearTimeout(timer); resolve(true); });
});

/**
 * Helper core (async). Seams: spawn, httpGet, timers. Closes only the child it spawned.
 * @returns {Promise<{status: number, headers: Record<string,string>, headerCounts: Record<string,number>}>}
 */
export async function runForwardProbe(rawSpec, seams = {}) {
  const spec = validateForwardSpec(rawSpec);
  const spawnFn = seams.spawn ?? spawn;
  const httpGet = seams.httpGet ?? nativeHttpGet;
  const timers = seams.timers ?? { setTimeout, clearTimeout };
  const deadlineMs = seams.deadlineMs ?? DEFAULT_DEADLINE_MS;
  const now = seams.now ?? Date.now;
  const deadlineAt = now() + deadlineMs;
  const remaining = () => Math.max(1, deadlineAt - now());

  const args = ['--context', PROBE_CONTEXT, '-n', spec.namespace, 'port-forward', '--address', '127.0.0.1', spec.resource, `:${spec.port}`];
  const child = spawnFn('kubectl', args, { stdio: ['ignore', 'pipe', 'pipe'], shell: false });
  child.on('error', () => {}); // keep spawn failures from escaping as uncaught; readiness handles them
  let deadlineTimer;
  try {
    const guard = new Promise((_, reject) => {
      deadlineTimer = timers.setTimeout(() => reject(probeError('deadline exceeded')), deadlineMs);
    });
    const body = (async () => {
      const port = await new Promise((resolve, reject) => {
        let captured = '';
        const onData = (chunk) => {
          if (captured.length < CAPTURE_LIMIT) captured = (captured + String(chunk)).slice(0, CAPTURE_LIMIT);
          const m = /Forwarding from 127\.0\.0\.1:(\d{1,5}) -> (\d{1,5})/.exec(captured);
          if (m) {
            const local = Number(m[1]);
            if (Number(m[2]) !== spec.port || local < 1 || local > 65535) return reject(probeError('forward not ready'));
            return resolve(local);
          }
          if (captured.length >= CAPTURE_LIMIT) reject(probeError('forward output exceeded bound'));
        };
        child.stdout?.on('data', onData);
        child.stderr?.on('data', () => {});
        child.once('error', () => reject(probeError('forward failed to start')));
        child.once('exit', () => reject(probeError('forward exited before ready')));
      });
      const res = await httpGet({ port, path: spec.path, headers: spec.headers, timeoutMs: remaining() }).catch(() => { throw probeError('request failed'); });
      if (!Number.isInteger(res?.status) || res.status < 100 || res.status > 599) throw probeError('response invalid');
      return { status: res.status, ...relevantHeaders(res.rawHeaders) };
    })();
    body.catch(() => {}); // settled via race below; avoid unhandled rejection after the deadline
    return await Promise.race([body, guard]);
  } finally {
    timers.clearTimeout(deadlineTimer);
    let settled = child.exitCode != null || child.signalCode != null;
    if (!settled) {
      child.kill('SIGTERM'); // only the owned child object
      settled = await waitFor(child, SETTLE_TERM_MS, timers);
    }
    if (!settled) {
      child.kill('SIGKILL');
      settled = await waitFor(child, SETTLE_KILL_MS, timers);
    }
    if (!settled) throw probeError('forward child did not settle');
  }
}

/**
 * Build the synchronous probe for the engine.
 * @param {{run: Function, spawnHelper?: Function, helperPath?: string, nodePath?: string, deadlineMs?: number}} options
 */
export function createNativeEdgeProbe(options) {
  const run = options?.run;
  const spawnHelper = options?.spawnHelper ?? spawnSync;
  const helperPath = options?.helperPath ?? fileURLToPath(import.meta.url);
  const nodePath = options?.nodePath ?? process.execPath;
  const deadlineMs = options?.deadlineMs ?? DEFAULT_DEADLINE_MS;
  return function probe(req) {
    if (typeof run !== 'function') throw probeError('transport unavailable');
    const spec = resolveForwardSpec(run, validateProbeRequest(req));
    const env = {};
    for (const k of ['PATH', 'HOME', 'KUBECONFIG']) if (process.env[k] !== undefined) env[k] = process.env[k];
    let res;
    try {
      res = spawnHelper(nodePath, [helperPath, '--helper', JSON.stringify({ ...spec, deadlineMs })], {
        encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'ignore'], shell: false,
        timeout: deadlineMs + SETTLE_TERM_MS + SETTLE_KILL_MS + 2_000, maxBuffer: HELPER_STDOUT_LIMIT, killSignal: 'SIGKILL',
      });
    } catch {
      throw probeError('helper failed to run');
    }
    if (!res || res.error || res.status !== 0) throw probeError('helper failed');
    return parseHelperOutput(res.stdout);
  };
}

/** Parse and re-validate helper stdout (bounded, exactly one JSON line). */
export function parseHelperOutput(stdout) {
  const text = typeof stdout === 'string' ? stdout : '';
  if (text.length === 0 || text.length > HELPER_STDOUT_LIMIT) throw probeError('helper output invalid');
  let value;
  try { value = JSON.parse(text.trim()); } catch { throw probeError('helper output invalid'); }
  if (!value || !Number.isInteger(value.status) || value.status < 100 || value.status > 599 || typeof value.headers !== 'object' || value.headers === null) {
    throw probeError('helper output invalid');
  }
  const headers = {};
  const headerCounts = {};
  for (const name of RELEVANT_RESPONSE_HEADERS) {
    const count = value.headerCounts?.[name] ?? 0;
    if (count > 1) throw probeError('duplicate marker or protocol header');
    if (count === 1) {
      if (typeof value.headers[name] !== 'string') throw probeError('helper output invalid');
      headers[name] = value.headers[name];
      headerCounts[name] = 1;
    }
  }
  return { status: value.status, headers, headerCounts };
}

async function helperMain(argv) {
  try {
    const spec = JSON.parse(argv[0] ?? '');
    const out = await runForwardProbe(spec, { deadlineMs: Number.isInteger(spec.deadlineMs) && spec.deadlineMs > 0 && spec.deadlineMs <= 60_000 ? spec.deadlineMs : DEFAULT_DEADLINE_MS });
    process.stdout.write(`${JSON.stringify(out)}\n`);
    return 0;
  } catch (error) {
    process.stderr.write(`${error?.edgeProbe ? error.message : 'edge probe transport: failed'}\n`);
    return 1;
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url) && process.argv[2] === '--helper') {
  helperMain(process.argv.slice(3)).then((code) => { process.exitCode = code; });
}
