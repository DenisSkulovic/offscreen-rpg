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
import { createNativeEdgeProbe } from './edge-probe.mjs';
import {
  EDGE_CONTEXT, EDGE_RECOVERY_ROOT_SEGMENTS, WEB_NAME, createReleaseEdgeDependencies, edgeRefusal,
  observeDataPlane, observeWebObjects, runPreparedEdgeTransition, validateApiCompatibilityReceipt,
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
    try { apiReceipt = JSON.parse(bytes[API_RECEIPT_FILE].toString('utf8')); } catch { throw refuse('api-compat-receipt.json is not JSON'); }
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

/** Read-only joined observation: objects plus data-plane markers. No write call is ever made. */
export function observeRelease({ run, probe }) {
  const obs = observeWebObjects(run);
  let dataPlane;
  try {
    const d = observeDataPlane(probe);
    dataPlane = Object.fromEntries(Object.entries(d).filter(([k]) => k !== 'paths').map(([k, v]) => [k, { status: v.status, error: v.error ? 'failed' : null }]));
  } catch { dataPlane = { error: 'data-plane observation failed' }; }
  return { objects: summarize(obs), readable: readable(obs), dataPlane };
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
        if (!a.some((x) => x === 'get')) throw refuse('observe permits only get');
        return exec(command, a, extra);
      };
      const probe = seams.probe ?? createNativeEdgeProbe({ run });
      const report = observeRelease({ run, probe });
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
