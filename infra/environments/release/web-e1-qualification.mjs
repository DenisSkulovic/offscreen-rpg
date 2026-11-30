#!/usr/bin/env node
/**
 * NEXT-E1-20 T04 | release-edge qualification operator route (G06/G07), construction only.
 *
 *   web-e1-qualification.mjs --context kind-offscreen-release --scenario observe
 *   web-e1-qualification.mjs --context kind-offscreen-release --scenario warm-restore|cold-refusal \
 *       --confirm-disposable kind-offscreen-release --prepared-dir <owner-private-dir>
 *
 * There is no second transition algorithm: warm/cold call the joined 19 `runPreparedEdgeTransition` with the
 * `createReleaseEdgeDependencies` adapter (T07 native probe) and only wrap two dependency seams for the
 * qualification-only intentional failure, which fires strictly AFTER the engine's own actual verification
 * (warm: postSwitchVerify; cold: refusal of the web Deployment create at the switch gate). Running this command
 * never implies live permission; the caller must hold the shared edge lock (FD 9) and an explicit authorization.
 * An API compatibility receipt is only ever read from owner-private custody and validated; nothing is issued.
 */
import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { parse as parseYaml } from 'yaml';
import { spawnSync } from 'node:child_process';
import { runPlatformCommand } from '../../platform/common/commands.mjs';
import { parseWorkloadDocuments } from '../../workloads/render.mjs';
import { createNativeEdgeProbe, SYNTHETIC_PROBE_COOKIE, SYNTHETIC_PROBE_TAG, SYNTHETIC_SSE_PATH } from './edge-probe.mjs';
import {
  DEFAULT_PROBE_PATHS, EDGE_CONTEXT, EDGE_RECOVERY_ROOT_SEGMENTS, WEB_NAME, createReleaseEdgeDependencies, edgeRefusal,
  evaluateDataPlane, loadApiCompatibilityReceipt, observeDataPlane, observeWebObjects, privateDirRefusals, readKubectlJson,
  runPreparedEdgeTransition, validateApiCompatibilityReceipt,
} from './edge-transition.mjs';
import {
  DEPLOYMENT_IMAGE_ID_ANNOTATION, parseLoaderReceiptMap, partitionPreparedEdgeDocuments,
} from './rollout.mjs';

export const SCENARIOS = Object.freeze(['observe', 'warm-restore', 'cold-refusal']);
export const SELECTION_FILE = 'selection.json';
export const APPLY_FILE = 'edge.apply.yaml';
export const RECEIPTS_FILE = 'loader-receipts.json';
export const API_RECEIPT_FILE = 'api-compat-receipt.json';
const REQUIRED_FILES = [SELECTION_FILE, APPLY_FILE, RECEIPTS_FILE];
const ALLOWED_FILES = new Set([...REQUIRED_FILES, API_RECEIPT_FILE, 'edge.yaml', 'object-storage-binding.json']);
const SHA40 = /^[0-9a-f]{40}$/;
const SHA256 = /^sha256:[0-9a-f]{64}$/;

const refuse = (message) => edgeRefusal(message);

/** Pure parser. Throws a refusal for anything outside the exact grammar. */
export function parseQualificationArgs(argv) {
  const opts = {};
  const known = new Set(['--context', '--scenario', '--confirm-disposable', '--prepared-dir']);
  if (!Array.isArray(argv) || argv.length % 2 !== 0) throw refuse('arguments must be --flag value pairs');
  for (let i = 0; i < argv.length; i += 2) {
    const [flag, value] = [argv[i], argv[i + 1]];
    if (!known.has(flag)) throw refuse(`unknown argument ${String(flag).slice(0, 40)}`);
    if (flag in opts) throw refuse(`duplicate ${flag}`);
    if (typeof value !== 'string' || value === '' || value.startsWith('--')) throw refuse(`${flag} needs a value`);
    opts[flag] = value;
  }
  if (opts['--context'] !== EDGE_CONTEXT) throw refuse(`explicit --context ${EDGE_CONTEXT} is required`);
  const scenario = opts['--scenario'];
  if (!SCENARIOS.includes(scenario)) throw refuse(`--scenario must be one of ${SCENARIOS.join('|')}`);
  if (scenario === 'observe') {
    if ('--confirm-disposable' in opts || '--prepared-dir' in opts) throw refuse('observe is read-only and takes no confirmation or prepared dir');
    return { context: EDGE_CONTEXT, scenario };
  }
  if (opts['--confirm-disposable'] !== EDGE_CONTEXT) throw refuse(`--confirm-disposable ${EDGE_CONTEXT} is required`);
  if (!opts['--prepared-dir']) throw refuse('--prepared-dir is required');
  return { context: EDGE_CONTEXT, scenario, preparedDir: opts['--prepared-dir'] };
}

const sha256 = (buf) => `sha256:${createHash('sha256').update(buf).digest('hex')}`;

function realFs() {
  return { lstat: lstatSync, readFile: readFileSync, readdir: readdirSync, mkdir: mkdirSync, uid: typeof process.getuid === 'function' ? process.getuid() : null };
}

export function qualificationRoot(home) {
  return join(home, ...EDGE_RECOVERY_ROOT_SEGMENTS);
}

function checkEntry(fs, path, { dir, mode }) {
  const st = fs.lstat(path);
  if (st.isSymbolicLink()) throw refuse(`${path} is a symlink`);
  if (dir ? !st.isDirectory() : !st.isFile()) throw refuse(`${path} has the wrong file type`);
  if (fs.uid != null && st.uid !== fs.uid) throw refuse(`${path} has a foreign owner`);
  if ((st.mode & 0o777) !== mode) throw refuse(`${path} mode is not ${mode.toString(8)}`);
}

/**
 * Validate the owner-private prepared directory. Prepared data is evidence, never authority: the engine
 * still revalidates every live observation. Returns parsed inputs; throws a refusal otherwise.
 */
export function validatePreparedSelection({ dir, home, headSha, fs = realFs() }) {
  const root = qualificationRoot(home);
  if (typeof dir !== 'string' || !isAbsolute(dir) || resolve(dir) !== dir || dirname(dir) !== root) {
    throw refuse(`prepared dir must be a direct child of ${root}`);
  }
  const parentRefusals = privateDirRefusals(root, 'prepared root', { lstat: fs.lstat });
  if (parentRefusals.length > 0) throw refuse(parentRefusals.join('; '));
  checkEntry(fs, dir, { dir: true, mode: 0o700 });
  const names = fs.readdir(dir);
  const foreign = names.filter((n) => !ALLOWED_FILES.has(n));
  if (foreign.length > 0) throw refuse(`prepared dir has unexpected entries: ${foreign.join(',')}`);
  for (const n of REQUIRED_FILES) if (!names.includes(n)) throw refuse(`prepared dir lacks ${n}`);
  const bytes = {};
  for (const n of names) {
    checkEntry(fs, join(dir, n), { dir: false, mode: 0o600 });
    bytes[n] = fs.readFile(join(dir, n));
  }
  let selection;
  try { selection = JSON.parse(bytes[SELECTION_FILE].toString('utf8')); } catch { throw refuse('selection.json is not JSON'); }
  const keys = Object.keys(selection ?? {}).sort().join(',');
  if (keys !== 'edgeApplySha256,images,loaderReceiptsSha256,selectedFamilies,sourceSha') throw refuse('selection.json has unexpected fields');
  if (!SHA40.test(selection.sourceSha ?? '')) throw refuse('selection sourceSha is malformed');
  if (selection.sourceSha !== headSha) throw refuse('selection sourceSha is stale: it differs from the joined worktree HEAD');
  const fam = selection.selectedFamilies;
  const ok = Array.isArray(fam) && (isDeepStrictEqual(fam, ['web', 'api']) || isDeepStrictEqual(fam, ['web']));
  if (!ok) throw refuse('selectedFamilies must be exactly ["web","api"] or ["web"]');
  if (selection.edgeApplySha256 !== sha256(bytes[APPLY_FILE])) throw refuse('edge.apply.yaml does not match its recorded SHA-256');
  if (selection.loaderReceiptsSha256 !== sha256(bytes[RECEIPTS_FILE])) throw refuse('loader-receipts.json does not match its recorded SHA-256');
  let rawReceipts; let loaderReceipts;
  try {
    rawReceipts = JSON.parse(bytes[RECEIPTS_FILE].toString('utf8'));
    loaderReceipts = parseLoaderReceiptMap(rawReceipts);
  } catch (error) { throw refuse(`loader receipts invalid: ${String(error?.message ?? error).slice(0, 200)}`); }
  if (!isDeepStrictEqual(Object.keys(loaderReceipts).sort(), [...fam].sort())) throw refuse('loader receipts do not cover exactly the selected families');
  const images = selection.images ?? {};
  if (!isDeepStrictEqual(Object.keys(images).sort(), [...fam].sort())) throw refuse('image mappings do not cover exactly the selected families');
  for (const f of fam) {
    const r = loaderReceipts[f];
    if (images[f]?.ref !== r.ref || images[f]?.digest !== r.digest || !SHA256.test(r.digest ?? '') || !String(r.ref).includes('@sha256:')) {
      throw refuse(`image mapping for ${f} is not bound to the parsed receipt ref/digest`);
    }
  }
  let apiReceipt = null;
  if (names.includes(API_RECEIPT_FILE)) {
    // Same owner-private receipt contract as install: shared loader, not a bespoke reader.
    const loaded = loadApiCompatibilityReceipt({ dir, home, lstat: fs.lstat, readFile: (p) => Buffer.from(fs.readFile(p)).toString('utf8') });
    if (!loaded.ok) throw refuse(`api-compat-receipt.json refused: ${loaded.refusals.join('; ')}`);
    apiReceipt = loaded.receipt;
  }
  let documents;
  try { documents = parseWorkloadDocuments(bytes[APPLY_FILE].toString('utf8')); } catch (error) { throw refuse(`edge.apply.yaml invalid: ${String(error?.message ?? error).slice(0, 200)}`); }
  return { selection, selectedFamilies: new Set(fam), loaderReceipts, documents, apiReceipt, applyPath: join(dir, APPLY_FILE), receiptsPath: join(dir, RECEIPTS_FILE) };
}

/**
 * B4 pre-effect gate. API selected while a web Deployment already serves: only a valid owner-private receipt
 * (identity-bound to the selected loader input) may proceed; adding web to the selection does not bypass it.
 * Issues nothing.
 */
export function apiCompatibilityGate({ selectedFamilies, webPresent, apiReceipt, sourceSha, loaderReceipts }) {
  if (!selectedFamilies.has('api') || !webPresent) return { ok: true, refusals: [] };
  const res = validateApiCompatibilityReceipt(apiReceipt, { candidateSourceSha: sourceSha, loaderReceipt: loaderReceipts.api });
  return res.ok ? res : { ok: false, refusals: res.refusals.map((r) => `API replacement unavailable under serving web: ${r}`) };
}

const projection = (obs) => ({
  deployment: obs.deployment.state === 'present'
    ? { uid: obs.deployment.value.metadata?.uid, replicas: obs.deployment.value.spec?.replicas, template: obs.deployment.value.spec?.template }
    : { state: obs.deployment.state },
  service: obs.service.state === 'present'
    ? { uid: obs.service.value.metadata?.uid, spec: { selector: obs.service.value.spec?.selector, ports: obs.service.value.spec?.ports } }
    : { state: obs.service.state },
});
const summarize = (obs) => ({
  deployment: obs.deployment.state === 'present'
    ? { state: 'present', uid: obs.deployment.value.metadata?.uid, resourceVersion: obs.deployment.value.metadata?.resourceVersion, replicas: obs.deployment.value.spec?.replicas }
    : { state: obs.deployment.state },
  service: obs.service.state === 'present'
    ? { state: 'present', uid: obs.service.value.metadata?.uid, resourceVersion: obs.service.value.metadata?.resourceVersion }
    : { state: obs.service.state },
  route: obs.route.state,
  pods: obs.pods.state === 'present' ? (obs.pods.value.items ?? []).length : obs.pods.state,
  endpoints: obs.slices.state === 'present'
    ? (obs.slices.value.items ?? []).reduce((n, s) => n + (s.endpoints ?? []).length, 0) : obs.slices.state,
});
const readable = (obs) => Object.values(obs).every((o) => o.state !== 'unreadable');

// ---- NEXT-E1-21 item 4: native read-only adverse markers and log-canary scan -----------------------------------
/** Nonsecret synthetic canaries. They are never real credentials and are never retained in any report. */
export const SYNTHETIC_CANARIES = Object.freeze({
  cookie: SYNTHETIC_PROBE_COOKIE,
  tag: SYNTHETIC_PROBE_TAG,
});
export const LOG_TARGETS = Object.freeze([
  Object.freeze({ namespace: 'lab-edge', name: 'game-api' }),
  Object.freeze({ namespace: 'gateway-system', name: 'lab-gateway-traefik' }),
]);
export const LOG_LIMIT_BYTES = 1_048_576;
const SINCE_UTC = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/;

/**
 * Read-only native sends of the fixed synthetic INVALID cookie and `v1.player.` tag on a guarded GET and the SSE URL,
 * against the actual owned Gateway and direct API through the existing native probe (whose allowlist admits only these
 * exact nonsecret values). Every response must be a client refusal (4xx); anything else, or a transport failure, is
 * FAIL (never PASS). Only sanitized {sends, refused, status} is retained: no header, body or status line text.
 */
export const SYNTHETIC_SEND_TARGETS = Object.freeze([
  ['edge', '/api/web/v1/me'], ['edge', SYNTHETIC_SSE_PATH], ['direct-api', '/api/web/v1/me'], ['direct-api', SYNTHETIC_SSE_PATH],
]);
export function sendSyntheticCredentials({ probe } = {}) {
  if (typeof probe !== 'function') return { status: 'FAIL', sends: 0, refused: 0, reason: 'probe transport missing' };
  const headers = { cookie: SYNTHETIC_PROBE_COOKIE, 'x-offscreen-owner': SYNTHETIC_PROBE_TAG };
  let refused = 0;
  for (const [target, path] of SYNTHETIC_SEND_TARGETS) {
    try {
      const r = probe({ target, method: 'GET', path, headers });
      if (Number.isInteger(r?.status) && r.status >= 400 && r.status < 500) refused += 1;
    } catch { /* a transport failure is not a refusal */ }
  }
  const sends = SYNTHETIC_SEND_TARGETS.length;
  return { status: refused === sends ? 'PASS' : 'FAIL', sends, refused };
}

export function canaryVariants(canaries = SYNTHETIC_CANARIES) {
  const out = [];
  for (const v of Object.values(canaries)) {
    out.push(v, encodeURIComponent(v), Buffer.from(v).toString('base64'), Buffer.from(v).toString('base64url'));
  }
  return [...new Set(out)];
}
export const detectCanaries = (text, canaries = SYNTHETIC_CANARIES) => canaryVariants(canaries).some((x) => String(text).includes(x));

/** Positive detector control, executed before any negative is trusted: injected canaries found, clean buffer not. */
export function detectorControl(detector = detectCanaries, canaries = SYNTHETIC_CANARIES) {
  const injected = Object.values(canaries).flatMap((v) => [`l ${v} x`, `q=${encodeURIComponent(v)}&`, `b ${Buffer.from(v).toString('base64')} z`]);
  const ok = injected.every((t) => detector(t, canaries) === true) && detector('clean line without any secret material', canaries) === false;
  return ok ? 'PASS' : 'FAIL';
}

/** Read-only log scan (get/logs through the fixed-context run seam). Retains only sanitized counts and booleans. */
export function scanLogCanaries({ run, sinceUtc, canaries = SYNTHETIC_CANARIES, detector = detectCanaries, limitBytes = LOG_LIMIT_BYTES }) {
  const result = { podCount: 0, containerCount: 0, bytesScanned: 0, detectorControl: detectorControl(detector, canaries), leaked: false, readable: true };
  const finish = () => ({ ...result, pass: result.readable && result.detectorControl === 'PASS' && !result.leaked && result.containerCount > 0 });
  if (typeof sinceUtc !== 'string' || !SINCE_UTC.test(sinceUtc)) return { ...finish(), readable: false, pass: false };
  const read = (ns, target, extra = []) => {
    let res;
    try { res = run('kubectl', ['--context', EDGE_CONTEXT, '-n', ns, 'logs', target, ...extra, `--since-time=${sinceUtc}`, `--limit-bytes=${limitBytes}`]); } catch { res = null; }
    if (!res || res.ok !== true || res.status !== 0 || typeof res.stdout !== 'string') { result.readable = false; return; }
    result.bytesScanned += Buffer.byteLength(res.stdout);
    if (detector(res.stdout, canaries)) result.leaked = true;
  };
  for (const { namespace, name } of LOG_TARGETS) {
    const dep = readKubectlJson(run, ['-n', namespace, 'get', 'deployment', name]);
    const sel = dep.state === 'present' ? dep.value?.spec?.selector?.matchLabels : null;
    if (!sel || Object.keys(sel).length === 0) { result.readable = false; continue; }
    const pods = readKubectlJson(run, ['-n', namespace, 'get', 'pods', '-l', Object.entries(sel).map(([k, v]) => `${k}=${v}`).join(',')]);
    const items = pods.state === 'present' ? (pods.value?.items ?? []) : null;
    if (!items || items.length === 0) { result.readable = false; continue; }
    const perPod = items.map((p) => ({ name: p.metadata?.name, containers: (p.spec?.containers ?? []).map((c) => c.name) }));
    result.podCount += perPod.length;
    result.containerCount += perPod.reduce((n, p) => n + p.containers.length, 0);
    if (perPod.length === 1 && perPod[0].containers.length === 1) read(namespace, `deployment/${name}`);
    else for (const p of perPod) for (const c of p.containers) read(namespace, `pod/${p.name}`, ['-c', c]);
  }
  return finish();
}

/**
 * Native adverse-marker negatives through the existing probe and the existing predicate: spoofed marker/protocol
 * request headers, the fixed near-prefix and unknown controls. Retains only a boolean and a refusal count.
 */
export function observeAdverseMarkers({ probe, webControl = 'legacy' }) {
  try {
    const refusals = evaluateDataPlane(observeDataPlane(probe, DEFAULT_PROBE_PATHS, { webControl }), { webControl });
    return { pass: refusals.length === 0, refusalCount: refusals.length };
  } catch { return { pass: false, refusalCount: -1 }; }
}

/** Read-only joined observation: objects plus data-plane markers. No write call is ever made. */
export function observeRelease({ run, probe, sinceUtc }) {
  const obs = observeWebObjects(run);
  let dataPlane;
  try {
    const d = observeDataPlane(probe);
    dataPlane = Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'paths').map(([k, v]) => [k, { status: v.status, error: v.error ? 'failed' : null }]));
  } catch { dataPlane = { error: 'data-plane observation failed' }; }
  const adverse = observeAdverseMarkers({ probe, webControl: obs.deployment.state === 'present' ? 'legacy' : 'not-applicable' });
  const logCanary = scanLogCanaries({ run, sinceUtc });
  return { objects: summarize(obs), readable: readable(obs) && logCanary.readable, dataPlane, adverse, logCanary, syntheticCredentialSends: sendSyntheticCredentials({ probe }) };
}

function gitHead(cwd) {
  const res = spawnSync('git', ['rev-parse', 'HEAD'], { cwd, encoding: 'utf8' });
  return res.status === 0 ? res.stdout.trim() : null;
}

/**
 * @param {string[]} argv
 * @param {{ home?: string, fs?: object, headSha?: Function, createDeps?: Function, exec?: Function, probe?: Function,
 *           readRoute?: Function, runEngine?: Function, observe?: Function, now?: Function, options?: object }} seams
 * @returns {{ code: number, report: object }}
 */
export function runQualification(argv, seams = {}) {
  const fail = (reasons, extra = {}) => ({ code: 1, report: { status: 'refused', pass: false, reasons: [].concat(reasons), ...extra } });
  let args;
  try { args = parseQualificationArgs(argv); } catch (error) { return { code: 2, report: { status: 'refused', pass: false, reasons: [error.message] } }; }
  try {
    const home = seams.home ?? homedir();
    const exec = seams.exec ?? runPlatformCommand;
    if (args.scenario === 'observe') {
      const run = (command, a, extra) => {
        if (command !== 'kubectl' || a[0] !== '--context' || a[1] !== EDGE_CONTEXT) throw refuse('only kubectl on the fixed release context is allowed');
        const rest = a.slice(2);
        while (rest[0] === '-n') rest.splice(0, 2);
        if (rest[0] !== 'get' && rest[0] !== 'logs') throw refuse('observe permits only get and logs');
        return exec(command, a, extra);
      };
      const probe = seams.probe ?? createNativeEdgeProbe({ run });
      const sinceUtc = (seams.sinceUtc ?? (() => new Date(Date.now() - 15 * 60_000).toISOString()))();
      const report = observeRelease({ run, probe, sinceUtc });
      return { code: report.readable ? 0 : 1, report: { status: 'observed', pass: false, scenario: 'observe', ...report } };
    }
    const fs = seams.fs ?? realFs();
    const headSha = (seams.headSha ?? (() => gitHead(dirname(fileURLToPath(import.meta.url)))))();
    const prepared = validatePreparedSelection({ dir: args.preparedDir, home, headSha, fs });
    const routeDocument = (seams.readRoute ?? (() => parseYaml(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'game-edge-route.yaml'), 'utf8'))))();
    const root = qualificationRoot(home);
    const recoveryDir = join(root, `qualification-run-${(seams.now ?? (() => new Date().toISOString().replace(/[^0-9A-Za-z]/g, '')))()}`);
    (fs.mkdir ?? mkdirSync)(recoveryDir, { mode: 0o700 });
    const state = { injected: false, verifiedBeforeInjection: false };
    const base = (seams.createDeps ?? createReleaseEdgeDependencies)({
      recoveryDir, loaderReceiptsFile: prepared.receiptsPath, exec,
      apiCompatibilityReceipt: prepared.apiReceipt ?? undefined, candidateSourceSha: prepared.selection.sourceSha,
      ...(seams.probe ? { probe: seams.probe } : {}), ...seams.options,
    });
    const partition = partitionPreparedEdgeDocuments({ documents: prepared.documents, selectedFamilies: prepared.selectedFamilies, loaderReceipts: prepared.loaderReceipts });
    const observe = seams.observe ?? observeWebObjects;
    const before = observe(base.run);
    if (!readable(before)) return fail('web state unreadable before qualification; unknown state is never proof', { recoveryDir });
    const webPresent = before.deployment.state === 'present';
    if (args.scenario === 'warm-restore') {
      if (!webPresent || before.service.state !== 'present') return fail('warm-restore requires a serving old web Deployment and Service', { recoveryDir });
      if (!partition.web) return fail('warm-restore requires web in the selection', { recoveryDir });
      const live = before.deployment.value.spec?.template?.metadata?.annotations?.[DEPLOYMENT_IMAGE_ID_ANNOTATION];
      if (live === prepared.loaderReceipts.web.digest) return fail('warm-restore requires an old web generation differing from the candidate', { recoveryDir });
    } else if (before.deployment.state !== 'absent' || before.service.state !== 'absent') {
      return fail('cold-refusal requires explicitly absent web Deployment and Service; never remove a live generation to fabricate it', { recoveryDir });
    }
    const gate = apiCompatibilityGate({ selectedFamilies: prepared.selectedFamilies, webPresent, apiReceipt: prepared.apiReceipt, sourceSha: prepared.selection.sourceSha, loaderReceipts: prepared.loaderReceipts });
    if (!gate.ok) return fail(gate.refusals, { recoveryDir });

    const deps = { ...base };
    if (args.scenario === 'warm-restore') {
      deps.postSwitchVerify = (arg) => {
        const real = typeof base.postSwitchVerify === 'function' ? base.postSwitchVerify(arg) : { ok: true };
        if (real?.ok === false) return real;
        // The engine reached here only after its own actual native verification of the candidate.
        state.verifiedBeforeInjection = true; state.injected = true;
        return { ok: false, refusals: ['qualification-injected failure after verified candidate serving'] };
      };
    } else {
      deps.createObject = (doc) => {
        if (doc?.kind === 'Deployment' && doc?.metadata?.name === WEB_NAME) {
          state.verifiedBeforeInjection = true; state.injected = true;
          return { ok: false, reason: 'qualification-injected cold refusal at the switch gate' };
        }
        return base.createObject(doc);
      };
    }
    const result = (seams.runEngine ?? runPreparedEdgeTransition)({
      documents: prepared.documents, selectedFamilies: prepared.selectedFamilies, loaderReceipts: prepared.loaderReceipts, routeDocument,
    }, deps);
    const after = observe(base.run);
    const reasons = [];
    if (!state.injected) reasons.push('intentional failure never fired (not a qualification outcome)');
    if (!readable(after)) reasons.push('post-run state unreadable; restoration unknown');
    if (args.scenario === 'warm-restore') {
      if (result.status !== 'restored') reasons.push(`engine status ${result.status}, not restored`);
      if (!isDeepStrictEqual(projection(before), projection(after))) reasons.push('restored web template/replicas/Service/UID differ from the captured original');
    } else {
      if (result.status !== 'parked' && result.status !== 'refused') reasons.push(`engine status ${result.status}, not a clean refusal`);
      const a = summarize(after);
      if (a.deployment.state !== 'absent' || a.pods !== 0 || a.endpoints !== 0) reasons.push('web Deployment/pods/endpoints are not all zero after cold refusal');
    }
    const pass = reasons.length === 0;
    return {
      code: pass ? 0 : 1,
      report: {
        status: pass ? 'expected-failure-restored' : 'not-pass', pass, scenario: args.scenario, engineStatus: result.status,
        injectedAfterActualVerification: state.verifiedBeforeInjection, reasons, engineReasons: result.reasons ?? [],
        before: summarize(before), after: summarize(after), trace: result.trace, recoveryDir,
      },
    };
  } catch (error) {
    return fail(`refused: ${String(error?.message ?? error).slice(0, 300)}`);
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const { code, report } = runQualification(process.argv.slice(2));
  process.stdout.write(`${JSON.stringify(report)}\n`);
  process.exitCode = code;
}
