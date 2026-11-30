/**
 * Maintained native-qualification STAGE DRIVER for WR-E1-06 (T01).
 *
 *   node apps/agent-worker/test/qualification.mjs --instance dev-N --run-id UUID \
 *        --stage <initial|lean|replay|replacement|two|one|finalize> --authorize-live worker-runtime-e1
 *
 * Every value is explicit (no defaults, no implicit context or namespace). The
 * driver never starts or stops Tilt, never scales/deletes/mutates Kubernetes and
 * never runs in the offline suite: all effects go through injected adapters.
 * `qualification.mjs` is not matched by `test/*.test.mjs`, and importing it has
 * no side effects (the CLI runs only when this file is the process entry).
 *
 * Journal: one private run journal per run id at
 *   <repoRoot>/.offscreen/qualification/<run-id>/journal.jsonl (0600), created by
 * the `initial` stage before any native activation, retained on interruption.
 * A stage is accepted only after a verified prior prefix of `stage-begin` /
 * `stage-end` pairs; a begin without an end (uncertain start) or a partial tail is
 * never resumed. Pure evaluators and the completeness oracle are exported.
 */

import * as nodeFs from 'node:fs';
import { createHash } from 'node:crypto';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { isCanonicalUuid } from '../../../tools/dev-environments/src/domain/dev-agent-worker.mjs';
import {
  appendJournal, closeRunJournal, openRunJournal, readRunJournal, runBurstSession, runMalformedSession,
} from '../../../tools/dev-environments/src/application/dev-agent-proof-session.mjs';

// ------------------------------------------------------------------ constants

export const AUTHORIZATION_TOKEN = 'worker-runtime-e1';
export const STAGES = Object.freeze(['initial', 'lean', 'replay', 'replacement', 'two', 'one', 'finalize']);
export const CASE_IDS = Object.freeze([
  'admission', 'normal', 'duplicate', 'malformed', 'lean-cold-1', 'lean-cold-2', 'idle', 'sequential-30', 'burst-5',
  'post-idle', 'replay', 'replacement', 'two-replicas', 'one-after-two', 'shutdown', 'privacy', 'cleanup',
]);
export const STAGE_CASES = Object.freeze({
  initial: [],
  lean: ['admission', 'lean-cold-1', 'normal', 'duplicate', 'malformed', 'idle', 'sequential-30', 'burst-5', 'post-idle'],
  replay: ['replay'],
  replacement: ['replacement', 'lean-cold-2'],
  two: ['two-replicas'],
  one: ['one-after-two'],
  finalize: ['shutdown', 'privacy', 'cleanup'],
});
export const MIB = 1048576;
export const PEAK_BOUND_BYTES = Object.freeze({ lean: 435 * MIB, fallback: 652 * MIB });
export const LIMIT_BYTES = Object.freeze({ lean: 512 * MIB, fallback: 768 * MIB });
export const TREND_DELTA_BYTES = 16 * MIB;
export const MIN_IDLE_SAMPLES = 60;
export const MAX_CONCURRENT_ACTIVITIES = 2;
export const SHUTDOWN_APP_MS = 35_000;
export const SHUTDOWN_GRACE_MS = 45_000;
export const REPLAY_BOUND_MS = 60_000;
export const WINDOW_MS = 20 * 60_000;
export const MAX_WINDOW_EXTENSION_MINUTES = 20;
export const SEQUENTIAL_COUNT = 30;
export const BURST_COUNT = 5;
export const AGENT_CONTEXT = 'kind-offscreen-dev';
export const REPLAY_ENTRY = '/app/apps/agent-worker/dist/client/replay.js';
const MAX_STORED_HISTORY_BYTES = 100_000;
const SETTLE_MS = 3000;
const SHA256 = /^[0-9a-f]{64}$/;
const IMAGE_ID = /^sha256:[0-9a-f]{64}$/;
const NS = /^[0-9]+$/;

export class QualificationError extends Error {
  constructor(code, message = code) { super(message); this.name = 'QualificationError'; this.code = code; }
}
const refuse = (code, message) => new QualificationError(code, message);
const sha256 = (text) => createHash('sha256').update(text).digest('hex');
const isRec = (v) => typeof v === 'object' && v !== null && !Array.isArray(v);

// ------------------------------------------------------------------ arguments

const ARG_FLAGS = ['instance', 'run-id', 'stage', 'authorize-live'];
const OPTIONAL_FLAGS = ['owner-permits-fallback', 'owner-extends-window-minutes', 'capacity-two-replicas'];

/** Strict `--flag value` parser. Unknown, duplicate, missing, malformed args refuse. */
export function parseArgs(argv) {
  if (!Array.isArray(argv) || argv.length % 2 !== 0) throw refuse('args-invalid', 'Arguments must be --flag value pairs.');
  const got = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (typeof flag !== 'string' || !flag.startsWith('--')) throw refuse('args-invalid');
    const name = flag.slice(2);
    if (![...ARG_FLAGS, ...OPTIONAL_FLAGS].includes(name)) throw refuse('args-unknown', `Unknown argument ${name}.`);
    if (Object.hasOwn(got, name)) throw refuse('args-duplicate', `Duplicate argument ${name}.`);
    if (typeof value !== 'string' || value.length === 0 || value.startsWith('--')) throw refuse('args-invalid', `Bad value for ${name}.`);
    got[name] = value;
  }
  for (const name of ARG_FLAGS) if (!Object.hasOwn(got, name)) throw refuse('args-missing', `Missing --${name}.`);
  // Authorization is judged before any other value so a wrong token never reaches an adapter.
  if (got['authorize-live'] !== AUTHORIZATION_TOKEN) throw refuse('authorization-refused', 'Wrong live authorization token.');
  if (!/^dev-[1-9][0-9]*$/.test(got.instance)) throw refuse('args-invalid', 'instance must be dev-N.');
  if (!isCanonicalUuid(got['run-id'])) throw refuse('args-invalid', 'run-id must be a canonical UUID.');
  if (!STAGES.includes(got.stage)) throw refuse('args-invalid', 'stage is not one of the fixed stages.');
  if (Object.hasOwn(got, 'owner-permits-fallback') && got['owner-permits-fallback'] !== 'true') throw refuse('args-invalid');
  if (Object.hasOwn(got, 'capacity-two-replicas') && (got['capacity-two-replicas'] !== 'not-admitted' || got.stage !== 'two')) {
    throw refuse('args-invalid', 'capacity-two-replicas accepts only not-admitted and only at stage two.');
  }
  let windowExtensionMs = 0;
  if (Object.hasOwn(got, 'owner-extends-window-minutes')) {
    const m = got['owner-extends-window-minutes'];
    if (!/^[1-9][0-9]?$/.test(m) || Number(m) > MAX_WINDOW_EXTENSION_MINUTES) throw refuse('args-invalid', 'Window extension is 1-20 whole minutes.');
    windowExtensionMs = Number(m) * 60_000;
  }
  return Object.freeze({
    instance: got.instance, runId: got['run-id'], stage: got.stage,
    ownerPermitsFallback: got['owner-permits-fallback'] === 'true',
    twoReplicasNotAdmitted: got['capacity-two-replicas'] === 'not-admitted',
    windowExtensionMs,
  });
}

// ------------------------------------------------------------ pure evaluators

export const workingSet = (current, inactiveFile) => Math.max(0, current - inactiveFile);

/** Nearest-rank quantile on a copy; throws on empty input. */
export function nearestRank(values, p) {
  if (!Array.isArray(values) || values.length === 0) throw refuse('quantile-empty');
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.max(1, Math.ceil(p * sorted.length)) - 1];
}

function median(values) {
  const s = [...values].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[m] : Math.floor((s[m - 1] + s[m]) / 2);
}

/**
 * Four contiguous 15 s bin medians of working set. Fails when strictly increasing in
 * all four or when the final median exceeds the first by MORE than 16 MiB; equality
 * alone passes (bounded diagnostic, not leak freedom).
 * Samples: [{ tMs, workingSet }] with tMs relative to the window start.
 */
export function evaluateTrend(samples) {
  const bins = [[], [], [], []];
  for (const s of samples) {
    const b = Math.floor(s.tMs / 15_000);
    if (b >= 0 && b < 4) bins[b].push(s.workingSet);
  }
  if (bins.some((b) => b.length === 0)) return { ok: false, reason: 'trend-insufficient-samples', medians: null };
  const medians = bins.map(median);
  const increasing = medians[0] < medians[1] && medians[1] < medians[2] && medians[2] < medians[3];
  if (increasing) return { ok: false, reason: 'trend-strictly-increasing', medians };
  if (medians[3] - medians[0] > TREND_DELTA_BYTES) return { ok: false, reason: 'trend-growth-16mib', medians };
  return { ok: true, reason: null, medians };
}

/**
 * Memory predicates for one pod and one phase.
 * capture: { podUid, phase, samples:[{tMs,current,inactiveFile}], peak, memoryMax,
 *   events:{oom,oom_kill}, restartCount, cpu:{nr_throttled,throttled_usec?}, cgroup:{verified,path} }
 * CPU throttling counters must be captured and are reported in `detail.cpu`; nonzero
 * throttling alone is not a failure (the accepted PROOF has no CPU predicate), but a
 * missing counter is.
 * config: { limitBytes, requestBytes, ownerPermitsFallback, sampled, trend }
 */
export function evaluateMemory(capture, config) {
  const reasons = [];
  const detail = { podUid: capture?.podUid ?? null, phase: capture?.phase ?? null };
  if (!isRec(capture)) return { ok: false, reasons: ['capture-missing'], detail };
  const profile = config.limitBytes === LIMIT_BYTES.lean ? 'lean' : config.limitBytes === LIMIT_BYTES.fallback ? 'fallback' : null;
  if (profile === null) reasons.push('unknown-profile');
  if (profile === 'fallback' && config.ownerPermitsFallback !== true) reasons.push('fallback-without-owner-permission');
  detail.profile = profile;
  if (capture.cgroup?.verified !== true) reasons.push('cgroup-unbound');
  if (!Number.isSafeInteger(capture.memoryMax) || capture.memoryMax !== config.limitBytes) reasons.push('memory-max-mismatch');
  if (!Number.isSafeInteger(capture.peak) || capture.peak < 0) reasons.push('peak-unknown');
  else if (profile !== null) {
    detail.peak = capture.peak;
    if (capture.peak > PEAK_BOUND_BYTES[profile]) reasons.push('peak-over-bound');
  }
  const ev = capture.events;
  if (!isRec(ev) || !Number.isSafeInteger(ev.oom) || !Number.isSafeInteger(ev.oom_kill)) reasons.push('oom-events-unknown');
  else if (ev.oom !== 0 || ev.oom_kill !== 0) reasons.push('oom-observed');
  if (!Number.isSafeInteger(capture.restartCount)) reasons.push('restart-count-unknown');
  else if (capture.restartCount !== 0) reasons.push('restarts-observed');
  if (!Number.isSafeInteger(capture.cpu?.nr_throttled)) reasons.push('throttle-unknown');
  else detail.cpu = { nr_throttled: capture.cpu.nr_throttled, throttled_usec: Number.isSafeInteger(capture.cpu.throttled_usec) ? capture.cpu.throttled_usec : null };
  if (config.sampled) {
    const samples = Array.isArray(capture.samples) ? capture.samples : [];
    if (samples.length < MIN_IDLE_SAMPLES) reasons.push('samples-insufficient');
    else if (!Number.isSafeInteger(config.requestBytes) || config.requestBytes <= 0) reasons.push('request-unknown');
    else {
      const ws = samples.map((s) => ({ tMs: s.tMs, workingSet: workingSet(s.current, s.inactiveFile) }));
      const p95 = nearestRank(ws.map((s) => s.workingSet), 0.95);
      detail.p95 = p95;
      if (p95 > config.requestBytes) reasons.push('p95-over-request');
      if (config.trend) {
        const t = evaluateTrend(ws);
        detail.medians = t.medians;
        if (!t.ok) reasons.push(t.reason);
      }
    }
  }
  return { ok: reasons.length === 0, reasons, detail };
}

/**
 * Max simultaneous Activity intervals per process generation from exact
 * model.started / model.completed|failed observations. Timestamps are monotonic
 * nanosecond decimal strings. Refuses missing start/end, duplicate and unmatched.
 */
export function activityConcurrency(events) {
  const reasons = [];
  const byKey = new Map();
  for (const e of events) {
    if (!['model.started', 'model.completed', 'model.failed'].includes(e?.event)) continue;
    if (typeof e.ts !== 'string' || !NS.test(e.ts)) { reasons.push('timestamp-invalid'); continue; }
    const key = `${e.generation}|${e.workflowId}|${e.runId}|${e.activityId}`;
    const slot = byKey.get(key) ?? { generation: e.generation, starts: [], ends: [] };
    (e.event === 'model.started' ? slot.starts : slot.ends).push(BigInt(e.ts));
    byKey.set(key, slot);
  }
  const perGen = new Map();
  for (const slot of byKey.values()) {
    if (slot.starts.length > 1 || slot.ends.length > 1) { reasons.push('interval-duplicate'); continue; }
    if (slot.starts.length === 0 || slot.ends.length === 0) { reasons.push('interval-unmatched'); continue; }
    if (slot.ends[0] < slot.starts[0]) { reasons.push('interval-negative'); continue; }
    const list = perGen.get(slot.generation) ?? [];
    list.push({ s: slot.starts[0], e: slot.ends[0] });
    perGen.set(slot.generation, list);
  }
  let max = 0;
  for (const list of perGen.values()) {
    const points = list.flatMap((i) => [{ t: i.s, d: 1 }, { t: i.e, d: -1 }]);
    points.sort((a, b) => (a.t < b.t ? -1 : a.t > b.t ? 1 : a.d - b.d)); // ends before starts at equal ts
    let cur = 0;
    for (const p of points) { cur += p.d; if (cur > max) max = cur; }
  }
  if (max > MAX_CONCURRENT_ACTIVITIES) reasons.push('concurrency-over-2');
  return { ok: reasons.length === 0, max, reasons: [...new Set(reasons)] };
}

/**
 * Verify start intents against observed exact histories and physical events.
 * intents: [{kind:'normal'|'malformed', missionId, mission, workflowId, runId}]
 * histories: normalized [{workflowId, runId, taskQueue, startType, startArgs, executions,
 *   schedules:[{eventId,type,activityId}], completions:[{scheduledEventId}], failures}]
 * events: [{event, podUid, generation, ts, workflowId, runId, activityId, attempt}]
 * ctx: { queue, workflowType, podGenerations: {podUid: generation} }
 */
export function verifyIntents(intents, histories, events, ctx) {
  const reasons = [];
  const claimed = new Set();
  const modelEvents = events.filter((e) => typeof e?.event === 'string' && e.event.startsWith('model.'));
  for (const it of intents) {
    const tag = it.missionId;
    const hs = histories.filter((h) => h.workflowId === it.workflowId && h.runId === it.runId);
    if (hs.length === 0) { reasons.push(`history-missing:${tag}`); continue; }
    if (hs.length > 1) { reasons.push(`history-duplicate:${tag}`); continue; }
    const h = hs[0];
    if (h.taskQueue !== ctx.queue) reasons.push(`history-wrong-queue:${tag}`);
    if (h.startType !== ctx.workflowType) reasons.push(`history-wrong-type:${tag}`);
    if (it.kind === 'normal' && !isDeepStrictEqual(h.startArgs, it.mission)) reasons.push(`history-wrong-args:${tag}`);
    if (h.executions !== 1) reasons.push(`history-executions:${tag}`);
    if (h.failures !== 0) reasons.push(`history-failures:${tag}`);
    const mine = modelEvents.filter((e) => e.workflowId === it.workflowId);
    mine.forEach((e) => claimed.add(e));
    if (it.kind === 'malformed') {
      if (h.schedules.length !== 0) reasons.push(`malformed-scheduled-activity:${tag}`);
      if (mine.length !== 0) reasons.push(`malformed-physical-event:${tag}`);
      continue;
    }
    const models = h.schedules.filter((s) => s.type === 'invokeModel');
    if (models.length !== 1 || h.schedules.length !== 1) { reasons.push(`history-schedule-cardinality:${tag}`); continue; }
    const comps = h.completions.filter((c) => c.scheduledEventId === models[0].eventId);
    if (comps.length !== 1 || h.completions.length !== 1) reasons.push(`history-completion-uncorrelated:${tag}`);
    const exact = (e) => e.workflowId === it.workflowId && e.runId === it.runId && e.activityId === models[0].activityId;
    const started = mine.filter((e) => e.event === 'model.started');
    const completed = mine.filter((e) => e.event === 'model.completed');
    if (mine.some((e) => e.event === 'model.failed')) reasons.push(`event-failed:${tag}`);
    if (started.length === 0 || completed.length === 0) reasons.push(`event-missing:${tag}`);
    if (started.length > 1 || completed.length > 1) reasons.push(`event-duplicate:${tag}`);
    if (started.length === 1 && completed.length === 1) {
      const [s] = started; const [c] = completed;
      if (!exact(s) || !exact(c)) reasons.push(`event-wrong-identity:${tag}`);
      if (s.attempt !== 1 || c.attempt !== 1) reasons.push(`event-wrong-attempt:${tag}`);
      if (s.generation !== c.generation || s.podUid !== c.podUid) reasons.push(`event-process-mismatch:${tag}`);
      if (ctx.podGenerations?.[s.podUid] !== s.generation) reasons.push(`event-wrong-generation:${tag}`);
      if (!NS.test(String(s.ts)) || !NS.test(String(c.ts)) || BigInt(c.ts) < BigInt(s.ts)) reasons.push(`event-order:${tag}`);
    }
  }
  if (modelEvents.some((e) => !claimed.has(e))) reasons.push('event-unmatched');
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] };
}

/** Privacy: no canary / synthetic payload text in the retained log text. */
export function evaluatePrivacy(rawText, canaries) {
  if (typeof rawText !== 'string') return { ok: false, hits: null, reasons: ['logs-missing'] };
  if (!Array.isArray(canaries) || canaries.length === 0) return { ok: false, hits: null, reasons: ['canaries-missing'] };
  const hits = canaries.filter((c) => rawText.includes(c)).length;
  return { ok: hits === 0, hits, reasons: hits === 0 ? [] : ['canary-in-logs'] };
}

/** Shutdown predicates for one terminated pod/process generation. */
export function evaluateShutdown(obs) {
  const reasons = [];
  if (!isRec(obs)) return { ok: false, reasons: ['shutdown-missing'] };
  const ns = (v) => (typeof v === 'string' && NS.test(v) ? BigInt(v) : null);
  if (obs.custody !== 'running' && obs.custody !== 'closed-after-finalize') reasons.push(`shutdown-custody:${String(obs.custody)}`);
  const sigterm = ns(obs.sigtermTs);
  const drop = ns(obs.readyDropTs);
  if (sigterm === null) reasons.push('sigterm-unobserved');
  if (drop === null) reasons.push('readiness-drop-unobserved');
  else if (sigterm !== null && drop < sigterm) reasons.push('readiness-drop-before-sigterm');
  if (obs.statusReadinessDropped !== true) reasons.push('independent-readiness-unobserved');
  if (obs.drainingObserved !== true || obs.stoppedObserved !== true) reasons.push('drain-events-missing');
  if (!Number.isFinite(obs.appDurationMs) || obs.appDurationMs > SHUTDOWN_APP_MS) reasons.push('app-shutdown-late');
  if (!Number.isFinite(obs.terminationMs) || obs.terminationMs > SHUTDOWN_GRACE_MS) reasons.push('grace-exceeded');
  if (obs.exitCode !== 0) reasons.push('exit-not-zero');
  if (obs.forcedKill !== false) reasons.push('forced-kill');
  if (obs.oomKilled !== false) reasons.push('oom-killed');
  return { ok: reasons.length === 0, reasons };
}

/** Identity/admission checklist from an observation fence and independent expectations. */
export function evaluateAdmission(obs, exp, instance) {
  const reasons = [];
  const need = (cond, code) => { if (!cond) reasons.push(code); };
  if (!isRec(obs) || !isRec(exp)) return { ok: false, reasons: ['admission-input-missing'] };
  need(obs.context === AGENT_CONTEXT, 'context-mismatch');
  need(obs.namespace === `offscreen-${instance}`, 'namespace-mismatch');
  need(obs.namespaceUid === exp.namespaceUid, 'namespace-uid-mismatch');
  need(obs.temporal?.id === exp.temporalId && obs.temporal?.registered === true && obs.temporal?.retentionSeconds === exp.temporalRetentionSeconds, 'temporal-identity');
  need(obs.queue === exp.queue, 'queue-mismatch');
  need(obs.image?.ref === exp.imageRef && obs.image?.fingerprint === exp.imageFingerprint &&
    obs.image?.loaderDigest === exp.loaderDigest && obs.image?.imageId === exp.imageId &&
    isDeepStrictEqual(obs.image?.nodes, exp.nodes) && obs.image?.kindTargetEqual === true, 'image-identity');
  need(obs.bundleSha256 === exp.bundleSha256 && SHA256.test(String(obs.bundleSha256)), 'bundle-sha-mismatch');
  need(Array.isArray(obs.pods) && obs.pods.length >= 1 && obs.pods.every((p) => isCanonicalUuid(p.uid) && p.ready === true && p.owner === exp.owner), 'pod-identity');
  need(obs.legacy?.six === true && obs.legacy?.three === true, 'legacy-roles-changed');
  need(obs.extras?.secrets === 0 && obs.extras?.services === 0 && obs.extras?.ingress === 0, 'extra-resources');
  need(obs.extras?.providerEnv === false && obs.extras?.appOtlp === false, 'provider-or-otlp-env');
  return { ok: reasons.length === 0, reasons };
}

/** Reasons that a normal-class client result does not match a completed canonical outcome. */
export function evaluateRunResult(result, uuid, payload, exp) {
  const reasons = [];
  if (!isRec(result) || result.classification !== 'completed') reasons.push(`classification:${result?.classification ?? 'missing'}`);
  else {
    if (result.workflowId !== exp.workflowId(uuid)) reasons.push('workflow-id-mismatch');
    if (!isCanonicalUuid(result.runId)) reasons.push('run-id-invalid');
    if (!isDeepStrictEqual(result.outcome, exp.outcomeOf(payload))) reasons.push('outcome-not-canonical');
  }
  return reasons;
}

/** Replay command as an argv ARRAY (never a shell string). Build only; an adapter executes it. */
export function buildReplayCommand({ imageRef, imageId, memoryBound, expectBundleSha256 }) {
  if (typeof imageRef !== 'string' || !/^[^\s'"`$;&|<>]+$/.test(imageRef)) throw refuse('replay-image-ref');
  if (!IMAGE_ID.test(String(imageId))) throw refuse('replay-image-id');
  if (typeof memoryBound !== 'string' || !/^[1-9][0-9]*[mg]$/.test(memoryBound)) throw refuse('replay-memory-bound');
  if (expectBundleSha256 !== undefined && !SHA256.test(String(expectBundleSha256))) throw refuse('replay-bundle-sha');
  return Object.freeze({
    // `-i` delivers the exact history on stdin. The container is created from the already verified immutable
    // image ID, never from the mutable tag, so the tag cannot move between verification and creation.
    argv: Object.freeze(['docker', 'run', '--rm', '-i', '--network', 'none', '--memory', memoryBound, '--entrypoint', 'node', imageId, REPLAY_ENTRY,
      ...(expectBundleSha256 === undefined ? [] : ['--expect-bundle-sha256', expectBundleSha256])]),
    expectImageId: imageId,
    provenanceImageRef: imageRef,
    timeoutMs: REPLAY_BOUND_MS,
  });
}

export function evaluateReplay(run, history, exp) {
  const reasons = [];
  if (!isRec(run)) return ['replay-not-run'];
  if (run.timedOut === true) reasons.push('replay-timeout');
  if (run.exitCode !== 0) reasons.push('replay-nonzero-exit');
  if (!Number.isFinite(run.durationMs) || run.durationMs > REPLAY_BOUND_MS) reasons.push('replay-over-60s');
  let out = null;
  try { out = JSON.parse(String(run.stdout).trim().split('\n').pop()); } catch { reasons.push('replay-output-invalid'); }
  if (out) {
    if (out.ok !== true) reasons.push('replay-not-ok');
    if (out.workflowId !== history.workflowId) reasons.push('replay-workflow-id');
    if (out.bundleSha256 !== exp.bundleSha256) reasons.push('replay-bundle-sha');
    if (out.physicalInvocations !== 0) reasons.push('replay-physical-invocation');
    if (!Number.isInteger(out.historyEvents) || out.historyEvents <= 0) reasons.push('replay-no-events');
  }
  return reasons;
}

// ------------------------------------------------------- journal and prefix

export const journalDir = (repoRoot, runId) => join(repoRoot, '.offscreen', 'qualification', runId);
export const journalPath = (repoRoot, runId) => join(journalDir(repoRoot, runId), 'journal.jsonl');

const ENVELOPE_CASES = new Set(['lean-cold-1', 'idle', 'sequential-30', 'burst-5', 'post-idle']);
/** Positively identified resource-envelope failures. Measurement or identity failures are NOT in this set. */
const ENVELOPE_REASONS = new Set(['peak-over-bound', 'p95-over-request', 'trend-strictly-increasing', 'trend-growth-16mib', 'oom-observed']);
const SETTLED_CLASSES = new Set(['completed', 'denied', 'duplicate', 'mismatch', 'refused']);
const reasonKey = (r) => String(r).split(':')[0];

/**
 * The fallback repeat is allowed only after a positively identified resource-envelope failure of the first
 * lean attempt with every attempted execution settled: each intent answered by a run row with a definite
 * classification (and a Run ID where one is required), every proof session finished successfully, no
 * unrelated or typed failure, no invalidation. Existence of a case-run row is never settlement.
 * @returns {{ eligible: boolean, reasons: string[] }}
 */
export function assessFallback(records) {
  const reasons = [];
  const first = (r) => (r.attempt ?? 1) === 1;
  const end = records.find((r) => r.type === 'stage-end' && r.stage === 'lean' && first(r));
  if (!end || end.halt !== true) return { eligible: false, reasons: ['first-attempt-not-halted'] };
  const failed = records.filter((r) => r.type === 'case' && r.stage === 'lean' && first(r) && r.outcome === 'FAIL');
  if (failed.length === 0) reasons.push('no-failed-case');
  let envelope = false;
  for (const f of failed) {
    if (!ENVELOPE_CASES.has(f.caseId)) { reasons.push(`unrelated-failure:${f.caseId}`); continue; }
    for (const r of f.reasons ?? []) {
      if (ENVELOPE_REASONS.has(reasonKey(r))) envelope = true;
      else reasons.push(`unrelated-reason:${f.caseId}:${reasonKey(r)}`);
    }
  }
  if (!envelope) reasons.push('no-resource-envelope-failure');
  for (const r of end.evidence?.reasons ?? []) {
    const m = /^final-high-water:([a-z-]+)/.exec(r);
    if (!m || !ENVELOPE_REASONS.has(m[1])) reasons.push(`unrelated-evidence:${reasonKey(r)}`);
  }
  if (records.some((r) => r.type === 'invalidate' && r.stage === 'lean' && first(r))) reasons.push('late-event-invalidation');
  if (records.some((r) => r.type === 'window-exhausted' && first(r))) reasons.push('window-exhausted');
  const leanBeginAt = records.find((r) => r.type === 'stage-begin' && r.stage === 'lean' && first(r));
  void leanBeginAt;
  for (const it of records.filter((r) => r.type === 'case-intent' && r.stage === 'lean' && first(r))) {
    const runs = records.filter((r) => r.type === 'case-run' && r.missionId === it.missionId && r.seqKey === it.seqKey);
    const run = runs[runs.length - 1];
    const needsRunId = it.kind === 'normal' || it.caseId === 'malformed';
    if (!run || !SETTLED_CLASSES.has(run.classification) || (needsRunId && !run.temporalRunId)) reasons.push(`unsettled-intent:${it.caseId}:${it.missionId}`);
  }
  const finals = new Map(records.filter((r) => r.type === 'final').map((r) => [r.stage, r]));
  for (const i of records.filter((r) => r.type === 'intent')) {
    const f = finals.get(i.stage);
    if (!f || f.success !== true || (f.unknown ?? []).length > 0) reasons.push(`unresolved-session:${i.stage}`);
  }
  for (const sh of records.filter((r) => r.type === 'shutdown-observed' && first(r))) void sh;
  return { eligible: reasons.length === 0, reasons: [...new Set(reasons)] };
}

/**
 * Verify the control prefix (stage-begin/stage-end pairs) before accepting `stage`.
 * Returns `{ attempt, repeat }`. Exactly one owner-authorized targeted fallback repeat of
 * the `lean` stage is allowed, and only after a halted first attempt; it requires
 * `ownerPermitsFallback` and is journaled as attempt 2. Nothing else repeats or resumes.
 */
export function verifyPrefix(records, stage, runId, opts = {}) {
  const idx = STAGES.indexOf(stage);
  const ctl = records.filter((r) => r.type === 'stage-begin' || r.type === 'stage-end');
  if (ctl.some((r) => r.runId !== undefined && r.runId !== runId)) throw refuse('journal-run-mismatch');
  if (idx === 0) {
    if (records.length !== 0) throw refuse('stage-already-recorded', 'initial requires a new journal.');
    return { attempt: 1, repeat: false };
  }
  if (records.length === 0) throw refuse('stage-prefix-missing', 'No verified prior prefix.');
  const leanBegins = ctl.filter((r) => r.type === 'stage-begin' && r.stage === 'lean');
  if (stage === 'lean' && leanBegins.length > 0) {
    // Targeted fallback repeat: only after exactly [initial, lean(halted)], once, with explicit owner permission.
    const shape = ctl.length === 4 && ctl[0].stage === 'initial' && ctl[1].stage === 'initial' && ctl[2].type === 'stage-begin' &&
      ctl[2].stage === 'lean' && ctl[3].type === 'stage-end' && ctl[3].stage === 'lean';
    if (!shape || ctl[3].halt !== true) throw refuse('stage-already-recorded', 'Stage lean is already recorded and is not a halted first attempt.');
    if (opts.ownerPermitsFallback !== true) throw refuse('fallback-repeat-unauthorized', 'A lean repeat needs explicit owner fallback permission.');
    const fb = assessFallback(records);
    if (!fb.eligible) throw refuse('fallback-not-eligible', `Fallback needs a settled resource-envelope failure: ${fb.reasons.join(',')}`);
    return { attempt: 2, repeat: true };
  }
  if (ctl.some((r) => r.stage === stage)) throw refuse('stage-already-recorded', `Stage ${stage} is already recorded.`);
  // A halted first lean attempt followed by its single authorized repeat collapses to one lean pair.
  let eff = ctl;
  if (leanBegins.length === 2) {
    const first = ctl.findIndex((r) => r.type === 'stage-begin' && r.stage === 'lean');
    const pair = ctl.slice(first, first + 2);
    if (ctl[first + 2]?.repeat !== true || pair[1]?.type !== 'stage-end' || pair[1].halt !== true) throw refuse('stage-out-of-order');
    eff = [...ctl.slice(0, first), ...ctl.slice(first + 2)];
  } else if (leanBegins.length > 2) throw refuse('stage-out-of-order', 'At most one fallback repeat.');
  const expected = STAGES.slice(0, idx).flatMap((s) => [['stage-begin', s], ['stage-end', s]]);
  if (eff.length < expected.length) {
    const last = eff[eff.length - 1];
    throw refuse(last?.type === 'stage-begin' ? 'stage-uncertain-start' : 'stage-prefix-missing',
      'Prior stage is incomplete; no automatic resume.');
  }
  if (eff.length > expected.length) throw refuse('stage-out-of-order');
  expected.forEach(([type, s], i) => {
    if (eff[i].type !== type || eff[i].stage !== s) throw refuse('stage-out-of-order');
  });
  if (eff.some((r) => r.type === 'stage-end' && r.halt === true)) throw refuse('prior-stage-halted', 'A prior stage failed; stop.');
  return { attempt: 1, repeat: false };
}

function appendRecords(path, fsx, records) {
  const handle = openRunJournal({ path, fs: fsx });
  try { for (const r of records) appendJournal(handle, r); } finally { closeRunJournal(handle); }
}
const TUPLE_KEYS = Object.freeze(['uid', 'name', 'node', 'containerId', 'restartCount', 'generation']);
const nonEmptyStr = (v) => typeof v === 'string' && v.length > 0;
/** Exact six-field serving identity of a fence Pod row, or null when any field is missing or malformed. */
export function podTuple(p) {
  if (!isRec(p) || !isCanonicalUuid(p.uid) || !nonEmptyStr(p.name) || !nonEmptyStr(p.node) || !nonEmptyStr(p.containerId) ||
    !Number.isSafeInteger(p.restartCount) || p.restartCount < 0 || !nonEmptyStr(p.generation)) return null;
  return Object.fromEntries(TUPLE_KEYS.map((k) => [k, p[k]]));
}
/** Ready (serving) Pod rows of a fence as uid -> exact tuple, or { error }. */
function servingTuples(fence) {
  const pods = fence?.pods;
  if (!Array.isArray(pods)) return { error: 'pods-unobserved' };
  if (new Set(pods.map((p) => p?.uid)).size !== pods.length) return { error: 'pod-uid-duplicate' };
  const tuples = new Map();
  for (const p of pods) {
    if (p?.ready !== true) continue;
    const t = podTuple(p);
    if (t === null) return { error: 'pod-tuple-incomplete' };
    tuples.set(t.uid, t);
  }
  return { tuples };
}
/** Every journaled fence's serving tuples; a UID with two identities is drift. Unobserved fences carry no identity. */
function journaledTuples(records) {
  const all = new Map();
  for (const r of records) {
    if ((r.type !== 'stage-begin' && r.type !== 'stage-end') || !Array.isArray(r.fence?.pods)) continue;
    const s = servingTuples(r.fence);
    if (s.error) return { error: s.error };
    for (const [uid, t] of s.tuples) {
      if (all.has(uid) && !isDeepStrictEqual(all.get(uid), t)) return { error: 'pod-identity-drift' };
      all.set(uid, t);
    }
  }
  return { tuples: all };
}
const sameServing = (x, y) => x.size === y.size && [...x].every(([uid, t]) => isDeepStrictEqual(y.get(uid), t));

function readRecords(path, fsx) {
  const r = readRunJournal(path, fsx);
  if (!r.ok) throw refuse(r.reason, 'Run journal is uncertain; stop.');
  return r.records;
}

// ---------------------------------------------------------- completeness oracle

/**
 * Derive per-case outcomes from the journal. Missing case => NOT RUN; duplicate case,
 * unknown case, truncated stage, invalidated evidence => FAIL. Overall PASS only when
 * all 17 cases are PASS and the structure is complete and exact.
 */
export function completenessOracle(records) {
  const structural = [];
  const byCase = new Map();
  // Attempts: only the latest attempt of a stage (the single authorized fallback repeat) is judged.
  // Earlier attempts stay in the journal as retained failure evidence.
  const latest = new Map();
  for (const r of records) if (r.type === 'stage-begin') latest.set(r.stage, (latest.get(r.stage) ?? 0) + 1);
  const stageOfCase = (caseId) => Object.keys(STAGE_CASES).find((st) => STAGE_CASES[st].includes(caseId));
  for (const r of records) {
    if (r.type !== 'case') continue;
    if (!CASE_IDS.includes(r.caseId)) { structural.push(`unknown-case:${r.caseId}`); continue; }
    if ((r.attempt ?? 1) !== (latest.get(stageOfCase(r.caseId)) ?? 1)) continue;
    const list = byCase.get(r.caseId) ?? [];
    list.push(r);
    byCase.set(r.caseId, list);
  }
  const stageEnd = new Map(records.filter((r) => r.type === 'stage-end').map((r) => [r.stage, r]));
  const begun = records.filter((r) => r.type === 'stage-begin').map((r) => r.stage);
  const endCount = new Map();
  for (const r of records) if (r.type === 'stage-end') endCount.set(r.stage, (endCount.get(r.stage) ?? 0) + 1);
  for (const [st, n] of latest) if ((endCount.get(st) ?? 0) < n) structural.push(`truncated-stage:${st}`);
  void begun;
  if (records.some((r) => r.type === 'window-exhausted')) structural.push('window-exhausted');
  const stageOf = (caseId) => Object.keys(STAGE_CASES).find((s) => STAGE_CASES[s].includes(caseId));
  const cases = CASE_IDS.map((caseId) => {
    const list = byCase.get(caseId) ?? [];
    if (list.length === 0) return { caseId, outcome: 'NOT RUN', reasons: ['case-absent'] };
    if (list.length > 1) return { caseId, outcome: 'FAIL', reasons: ['case-duplicate'] };
    const rec = list[0];
    const end = stageEnd.get(stageOf(caseId));
    const reasons = [...(rec.reasons ?? [])];
    let outcome = rec.outcome;
    if (!['PASS', 'FAIL', 'NOT RUN'].includes(outcome)) { outcome = 'FAIL'; reasons.push('outcome-invalid'); }
    if (outcome === 'PASS' && reasons.length > 0) outcome = 'FAIL';
    if (outcome === 'PASS' && !end) { outcome = 'FAIL'; reasons.push('stage-truncated'); }
    if (outcome === 'PASS' && end?.evidence && end.evidence.ok !== true && rec.usesEvents !== false) {
      outcome = 'FAIL';
      reasons.push(...end.evidence.reasons.map((x) => `stage-evidence:${x}`));
    }
    if (outcome === 'PASS' && records.some((r) => r.type === 'invalidate' && r.stage === stageOf(caseId) && (r.attempt ?? 1) === (latest.get(stageOf(caseId)) ?? 1))) {
      outcome = 'FAIL'; reasons.push('late-event-invalidated');
    }
    return { caseId, outcome, reasons };
  });
  // Every recorded intent must be answered by a recorded run (no silent drop).
  for (const r of records) {
    if (r.type === 'case-intent' && !records.some((x) => x.type === 'case-run' && x.missionId === r.missionId && x.caseId === r.caseId && x.seqKey === r.seqKey)) {
      structural.push(`intent-unanswered:${r.missionId}`);
    }
  }
  const overall = structural.length === 0 && cases.every((c) => c.outcome === 'PASS') ? 'PASS' : 'FAIL';
  return { overall, cases, structural };
}

/** SHA-bound summarized receipt (no raw histories, payloads or credentials). */
export function buildReceipt(records, { runId, instance, exp, ownerPermitsFallback, now }) {
  const oracle = completenessOracle(records);
  const begins = records.filter((r) => r.type === 'stage-begin');
  const ends = records.filter((r) => r.type === 'stage-end');
  const first = begins[0]?.fence ?? {};
  return {
    schema: 'wr-e1-06-native-qualification/1',
    runId, instance, generatedAt: now,
    sourceSha: exp.sourceSha, image: { ref: exp.imageRef, fingerprint: exp.imageFingerprint, loaderDigest: exp.loaderDigest, imageId: exp.imageId },
    pins: exp.pins, pluginSnapshot: exp.pluginSnapshot, nodes: exp.nodes, bundleSha256: exp.bundleSha256,
    ownerPermitsFallback: ownerPermitsFallback === true,
    identities: { context: first.context ?? null, namespace: first.namespace ?? null, namespaceUid: first.namespaceUid ?? null, temporal: first.temporal ?? null },
    pods: records.filter((r) => r.type === 'memory').map((r) => r.summary),
    durations: ends.map((e) => ({ stage: e.stage, startedAt: begins.find((b) => b.stage === e.stage)?.at ?? null, endedAt: e.at })),
    cases: oracle.cases, structural: oracle.structural, overall: oracle.overall,
  };
}

// ---------------------------------------------------------------- stage runner

const mission = (missionId, input) => ({
  version: 1, missionId, definitionId: 'storyteller-developer', definitionVersion: 1, input, requestedTools: [], maxSteps: 1,
});
const pass = (caseId, detail = {}, usesEvents = true) => ({ caseId, outcome: 'PASS', reasons: [], detail, usesEvents });
const fail = (caseId, reasons, detail = {}, usesEvents = true) => ({ caseId, outcome: 'FAIL', reasons: [...reasons], detail, usesEvents });
const decide = (caseId, reasons, detail, usesEvents) => (reasons.length === 0 ? pass(caseId, detail, usesEvents) : fail(caseId, reasons, detail, usesEvents));
const notRun = (caseId, reason) => ({ caseId, outcome: 'NOT RUN', reasons: [reason], detail: {}, usesEvents: false });

const STATIC_EXP_KEYS = ['queue', 'workflowType', 'owner', 'workflowId', 'outcomeOf', 'replayMemoryBound'];
const ARTIFACT_KEYS = ['imageRef', 'imageFingerprint', 'loaderDigest', 'imageId', 'bundleSha256', 'pins', 'pluginSnapshot', 'nodes'];
const INITIAL_KEYS = ['sourceSha', 'namespaceUid', 'temporalId', 'temporalRetentionSeconds'];
export const NORMAL_CALL_MS = 50_000;
export const PROOF_SESSION_MS = 95_000;
const EVIDENCE_CAP_MS = 90_000;
export const CANONICAL_WORKLOADS = Object.freeze(['game-api', 'game-authority', 'game-control', 'game-executor', 'game-relay', 'game-web']);
export const CANONICAL_SERVICES = Object.freeze(['game-api', 'game-authority', 'game-web']);

/** Bounded remaining-time budget for one operation, capped by `capMs`. Throws when nothing is left. */
function budgetOf(ctx, capMs) {
  if (ctx.windowEndMs === null) return capMs;
  const remaining = ctx.windowEndMs - ctx.nowMs();
  if (remaining <= 0) throw refuse('window-exhausted', 'The 20-minute native specimen window is exhausted.');
  return Math.min(capMs, remaining);
}

/** Run `fn(budgetMs)` inside the remaining window: the adapter receives the budget and a local timer backs it. */
async function timed(ctx, capMs, fn) {
  const ms = budgetOf(ctx, capMs);
  if (ctx.windowEndMs === null) return fn(ms);
  let timer;
  const expiry = new Promise((_, reject) => { timer = setTimeout(() => reject(refuse('window-exhausted', 'Operation exceeded the remaining window.')), ms + 1000); });
  try { return await Promise.race([fn(ms), expiry]); } finally { clearTimeout(timer); }
}

/** Identity every later stage must still match. Never re-derived from whatever is active now. */
export function journaledIdentity(records) {
  const initial = records.find((r) => r.type === 'stage-begin' && r.stage === 'initial')?.initial ?? null;
  const artifact = records.find((r) => r.type === 'stage-begin' && r.stage === 'lean')?.artifact ?? null;
  return { initial, artifact };
}

const sameFields = (x, y, keys) => keys.every((k) => isDeepStrictEqual(x?.[k], y?.[k]));

/** Run one stage with injected adapters. Returns { stage, cases, halted, stageEnd }. */
export async function runStage({ args, adapters: a }) {
  const { stage, runId, instance } = args;
  const idx = STAGES.indexOf(stage);
  const path = journalPath(a.repoRoot, runId);
  const fsx = a.fs ?? nodeFs;
  // 1. prefix before any adapter that can touch the environment
  if (idx === 0) {
    if (fsx.existsSync(path)) throw refuse('stage-already-recorded', 'Journal already exists.');
    if (a.isGitIgnored(journalDir(a.repoRoot, runId)) !== true) throw refuse('journal-dir-not-ignored', 'Run directory must be Git-ignored.');
    const handle = openRunJournal({ path, create: true, fs: fsx });
    closeRunJournal(handle);
  }
  const records0 = readRecords(path, fsx);
  const { attempt, repeat } = verifyPrefix(records0, stage, runId, { ownerPermitsFallback: args.ownerPermitsFallback });
  const nowMs = () => (typeof a.clock.nowMs === 'function' ? a.clock.nowMs() : Date.parse(a.clock.nowIso()));
  // 2. source and identity. The clean committed source must equal the initial journaled source on every stage.
  const base = await a.expectations();
  if (base.worktreeClean !== true) throw refuse('worktree-dirty', 'Tracked or non-ignored untracked changes are present.');
  const journaled = journaledIdentity(records0);
  let initial = journaled.initial;
  let artifact = journaled.artifact;
  if (idx === 0) {
    const ident = await a.initialIdentity();
    if (ident.sourceSha !== base.sourceSha) throw refuse('source-drift', 'Initial identity and worktree HEAD differ.');
    initial = { ...Object.fromEntries(INITIAL_KEYS.map((k) => [k, ident[k]])), owner: instance, inventory: ident.inventory, temporalName: ident.temporalName ?? null };
  } else {
    if (initial === null) throw refuse('initial-identity-missing', 'No journaled initial tenant identity.');
    if (base.sourceSha !== initial.sourceSha) throw refuse('source-drift', 'Source changed since the initial stage.');
    if (stage === 'lean') {
      const live = await a.admittedArtifact();
      const found = Object.fromEntries(ARTIFACT_KEYS.map((k) => [k, live[k]]));
      if (live.namespaceUid !== initial.namespaceUid || live.temporalId !== initial.temporalId) throw refuse('tenant-drift', 'Admitted record tenant differs from the initial identity.');
      if (attempt === 1) {
        if (ARTIFACT_KEYS.some((k) => found[k] === null || found[k] === undefined)) throw refuse('artifact-unadmitted', 'No complete admitted immutable artifact identity.');
        artifact = found;
      } else if (!isDeepStrictEqual(found, artifact)) throw refuse('artifact-drift', 'The fallback repeat must use the same immutable artifact.');
    } else if (artifact === null) throw refuse('artifact-missing', 'No journaled first admitted artifact.');
  }
  const exp = Object.freeze({
    ...Object.fromEntries(STATIC_EXP_KEYS.map((k) => [k, base[k]])),
    ...(initial ?? {}), ...(artifact ?? {}), sourceSha: initial.sourceSha,
    temporalRetentionSeconds: initial.temporalRetentionSeconds,
  });
  const before = await a.observe({ phase: 'before', stage });
  if (initial && idx > 0) {
    if (before.namespaceUid !== initial.namespaceUid || before.temporal?.id !== initial.temporalId ||
      before.temporal?.retentionSeconds !== initial.temporalRetentionSeconds) throw refuse('fence-mismatch', 'Cluster/namespace/Temporal identity changed.');
  }
  if (before.context !== AGENT_CONTEXT || before.namespace !== `offscreen-${instance}`) throw refuse('fence-mismatch', 'Wrong context or namespace.');
  if (idx === 0) {
    // A never-selected (or parked) owned slot: canonical legacy inventory, zero optional workload, settled custody.
    const bad = [];
    if (before.legacy?.six !== true || before.legacy?.three !== true) bad.push('legacy-inventory-noncanonical');
    if ((before.pods ?? []).length !== 0 || before.replicas !== 0) bad.push('optional-workload-present');
    if (!['not-selected', 'parked'].includes(before.parked?.verdict)) bad.push('optional-state-not-parked');
    if (before.custody?.pending !== false || before.custody?.lockHeld !== false || before.owned?.processesStopped !== true) bad.push('custody-uncertain');
    if (before.temporal?.registered !== true || !Number.isSafeInteger(before.temporal?.retentionSeconds)) bad.push('temporal-unregistered');
    if (bad.length > 0) throw refuse(bad[0], `Initial slot refused: ${bad.join(',')}`);
    initial = { ...initial, inventory: before.inventory ?? initial.inventory };
  }
  // Serving identity fence: complete exact tuples, no duplicate UID, never a changed identity for a journaled UID.
  let beginServing = new Map();
  if (idx > 0) {
    const prior = journaledTuples(records0);
    if (prior.error) throw refuse(prior.error, 'Prior journal fences carry an inconsistent Pod identity.');
    const now = servingTuples(before);
    if (now.error) throw refuse(now.error, 'Observed Pods lack an exact complete identity.');
    for (const [uid, t] of now.tuples) if (prior.tuples.has(uid) && !isDeepStrictEqual(prior.tuples.get(uid), t)) throw refuse('pod-identity-drift', 'A journaled Pod UID changed identity.');
    beginServing = now.tuples;
  }
  const at = () => a.clock.nowIso();
  const beginAt = at();
  appendRecords(path, fsx, [{
    type: 'stage-begin', stage, runId, at: beginAt, fence: before, ownerPermitsFallback: args.ownerPermitsFallback,
    attempt, ...(repeat ? { repeat: true } : {}), ...(args.windowExtensionMs ? { windowExtensionMs: args.windowExtensionMs } : {}),
    ...(idx === 0 ? { initial } : {}),
    ...(stage === 'lean' && attempt === 1 ? { artifact } : {}),
  }]);
  // The 20-minute native specimen window opens at the FIRST lean begin (after the separately bounded image
  // build) and is never reset by a fallback repeat; journaled owner extensions add to it.
  const recsNow = readRecords(path, fsx);
  const leanBegin = recsNow.find((r) => r.type === 'stage-begin' && r.stage === 'lean');
  const windowOpenMs = leanBegin ? Date.parse(leanBegin.at) : null;
  const extensionMs = leanBegin ? recsNow.filter((r) => r.type === 'stage-begin' && Date.parse(r.at) >= windowOpenMs).reduce((n, r) => n + (r.windowExtensionMs ?? 0), 0) : 0;
  const windowEndMs = windowOpenMs === null ? null : windowOpenMs + WINDOW_MS + extensionMs;
  const ctx = {
    args, a, exp, path, fsx, before, stage, runId, instance,
    attempt, repeat, windowEndMs, nowMs, priorRecords: records0, exhausted: false,
    /** Refuse an operation whose worst-case duration does not fit the remaining window. */
    guard(needMs = 0) {
      if (windowEndMs === null) return;
      if (nowMs() + needMs > windowEndMs) throw refuse('window-exhausted', 'The 20-minute native specimen window cannot cover this operation.');
    },
    budget: (capMs) => budgetOf(ctx, capMs),
    timed: (capMs, fn) => timed(ctx, capMs, fn),
    slot: { ...(a.slot ?? {}), image: exp.imageRef },
    recs: () => readRecords(path, fsx),
    pods: before.pods ?? [],
    podGenerations: Object.fromEntries((before.pods ?? []).map((p) => [p.uid, p.generation])),
    stageIntents: [],
    canaries: [],
  };
  // shutdown evidence for pods that served in the previous stage and are gone now
  if (idx > 0) await recordPriorShutdowns(ctx);

  const out = [];
  let halted = null;
  for (const caseId of STAGE_CASES[stage]) {
    let r;
    if (halted) r = notRun(caseId, `halted-after:${halted}`);
    else {
      try { ctx.guard(); r = await CASES[caseId](ctx); } catch (e) {
        if (e?.code === 'window-exhausted') ctx.exhausted = true;
        r = fail(caseId, [`typed-error:${e?.code ?? e?.id ?? 'error'}`], {}, false);
      }
      if (r.outcome === 'FAIL') halted = caseId;
    }
    out.push(r);
    appendRecords(path, fsx, [{ type: 'case', stage, attempt, ...r }]);
  }
  // stage-level evidence: collected after physical settlement, joined to every intent, inside the window
  let evidence = { ok: true, reasons: [] };
  if (idx > 0 && stage !== 'replay' && stage !== 'finalize') {
    try { evidence = await stageEvidence(ctx); } catch (e) { evidence = { ok: false, reasons: [`evidence-failed:${e?.code ?? 'error'}`] }; }
  }
  let after;
  try { after = await ctx.timed(30_000, (ms) => a.observe({ phase: 'after', stage, budgetMs: ms })); } catch (e) {
    after = { unobserved: true, reason: e?.code ?? 'error' };
    evidence = { ok: false, reasons: [...evidence.reasons, `final-observation-unavailable:${e?.code ?? 'error'}`] };
  }
  if (idx > 0 && stage !== 'finalize' && after.unobserved !== true) {
    // The begin fence's serving set and tuples must be exactly the end fence's; a change is never success.
    const end = servingTuples(after);
    if (end.error || !sameServing(beginServing, end.tuples)) evidence = { ok: false, reasons: [...evidence.reasons, `serving-set-changed${end.error ? `:${end.error}` : ''}`] };
  }
  if (ctx.exhausted || evidence.reasons.some((r) => r.includes('window-exhausted'))) {
    appendRecords(path, fsx, [{ type: 'window-exhausted', stage, attempt, at: at() }]);
    evidence = { ok: false, reasons: [...new Set([...evidence.reasons, 'window-exhausted'])] };
  }
  if (stage === 'finalize' && evidence.ok !== true) {
    // Final evidence that could not be taken or is invalid (including a failed watcher) is never a clean finalize:
    // durable invalidation before stage-end. The detailed observation failure stays in the stage-end evidence reasons.
    appendRecords(path, fsx, [{ type: 'invalidate', stage, attempt, reason: 'final-evidence-invalid' }]);
  }
  const stageEnd = {
    type: 'stage-end', stage, runId, at: at(), attempt, fence: after, evidence, halt: halted !== null || !evidence.ok,
    cases: STAGE_CASES[stage],
  };
  appendRecords(path, fsx, [stageEnd]);
  if (stage === 'finalize') {
    // Receipt completion is inside the same deadline: after exhaustion the receipt can only say FAIL.
    if (windowEndMs !== null && nowMs() > windowEndMs) appendRecords(path, fsx, [{ type: 'window-exhausted', stage, attempt, at: at() }]);
    const records = ctx.recs();
    const receipt = buildReceipt(records, { runId, instance, exp, ownerPermitsFallback: records.some((r) => r.type === 'stage-begin' && r.ownerPermitsFallback), now: at() });
    await a.evidence.write(receipt);
    return { stage, cases: out, halted, stageEnd, receipt };
  }
  return { stage, cases: out, halted, stageEnd };
}

async function recordPriorShutdowns(ctx) {
  const { a, path, fsx, stage } = ctx;
  // The journal as it was BEFORE this stage began (a repeat attempt shares its stage name with the failed one).
  const recs = ctx.priorRecords;
  const prevEnd = [...recs].reverse().find((r) => r.type === 'stage-end');
  const prevBegin = [...recs].reverse().find((r) => r.type === 'stage-begin' && r.stage === prevEnd?.stage);
  const was = new Map((prevBegin?.fence?.pods ?? []).map((p) => [p.uid, p]));
  const now = new Set(ctx.pods.map((p) => p.uid));
  const gone = [...was.keys()].filter((uid) => !now.has(uid));
  const rows = [];
  for (const uid of gone) {
    let obs = null;
    let code = null;
    try { obs = await ctx.timed(60_000, (ms) => a.shutdown.collect({ podUid: uid, generation: was.get(uid).generation, budgetMs: ms })); } catch (e) { code = e?.code ?? 'error'; if (code === 'window-exhausted') ctx.exhausted = true; }
    const ev = code ? { ok: false, reasons: [code] } : evaluateShutdown(obs);
    rows.push({ type: 'shutdown-observed', stage, podUid: uid, ok: ev.ok, reasons: ev.reasons, summary: obs ? { custody: obs.custody ?? null, exitCode: obs.exitCode, appDurationMs: obs.appDurationMs, terminationMs: obs.terminationMs } : null });
  }
  if (rows.length > 0) appendRecords(path, fsx, rows);
}

/** Collect events after physical settlement; a count change between reads is a late event. */
async function collectSettled(ctx, pods) {
  const { a } = ctx;
  const uids = pods.map((p) => p.uid);
  const first = await ctx.timed(60_000, (ms) => a.logs.collect({ podUids: uids, budgetMs: ms }));
  ctx.guard(SETTLE_MS);
  await a.clock.sleep(SETTLE_MS);
  const second = await ctx.timed(60_000, (ms) => a.logs.collect({ podUids: uids, budgetMs: ms }));
  const late = second.events.length !== first.events.length || sha256(second.rawText) !== sha256(first.rawText);
  return { events: second.events, rawText: second.rawText, late };
}

/** Ordered Activity identity tuples of one serving Pod, projected exactly as verifyIntents selects model events. */
export function activityTuples(events, uid) {
  return events.filter((e) => typeof e?.event === 'string' && e.event.startsWith('model.') && e.podUid === uid)
    .map((e) => [e.event, e.podUid, e.generation, e.ts, e.workflowId, e.runId, e.activityId, e.attempt]);
}
const tupleDigest = (tuples) => sha256(JSON.stringify(tuples));
function activityFence(stage, attempt, uid, events) {
  const t = activityTuples(events, uid);
  return { type: 'activity-log-fence', stage, attempt, podUid: uid, count: t.length, sha256: tupleDigest(t) };
}

/**
 * Compare every admitted attempt's persisted Activity fence with the complete terminal retained stream. Returns the
 * reasons and the stage attempts to invalidate. Fences of earlier stages for the same Pod must be exact prefixes.
 */
export function finalActivityCheck(recs, terminalEvents) {
  const reasons = [];
  const invalidate = [];
  const latest = new Map();
  for (const r of recs.filter((x) => x.type === 'stage-begin')) latest.set(r.stage, Math.max(latest.get(r.stage) ?? 0, r.attempt ?? 1));
  for (const [stage, attempt] of latest) {
    if (['initial', 'replay', 'finalize'].includes(stage)) continue;
    const begin = [...recs].reverse().find((r) => r.type === 'stage-begin' && r.stage === stage && (r.attempt ?? 1) === attempt);
    for (const p of begin?.fence?.pods ?? []) {
      const fences = recs.filter((r) => r.type === 'activity-log-fence' && r.stage === stage && (r.attempt ?? 1) === attempt && r.podUid === p.uid);
      const bad = (why) => { reasons.push(`${why}:${stage}:${p.uid}`); invalidate.push({ stage, attempt, reason: `${why}:${p.uid}` }); };
      if (fences.length !== 1) { bad(fences.length === 0 ? 'activity-fence-missing' : 'activity-fence-duplicate'); continue; }
      const term = activityTuples(terminalEvents, p.uid);
      const f = fences[0];
      if (!Number.isSafeInteger(f.count) || f.count > term.length || tupleDigest(term.slice(0, f.count)) !== f.sha256) bad('activity-evidence-changed');
    }
  }
  // The latest fence of each Pod must cover the complete terminal stream (no extra Activity evidence after it).
  const lastFence = new Map();
  for (const r of recs.filter((x) => x.type === 'activity-log-fence')) lastFence.set(r.podUid, r);
  for (const [uid, f] of lastFence) {
    const term = activityTuples(terminalEvents, uid);
    if (term.length !== f.count || tupleDigest(term) !== f.sha256) {
      reasons.push(`activity-evidence-extra-or-changed:${uid}`);
      if (!invalidate.some((i) => i.stage === f.stage && i.attempt === f.attempt)) invalidate.push({ stage: f.stage, attempt: f.attempt ?? 1, reason: `activity-evidence-extra-or-changed:${uid}` });
    }
  }
  return { reasons: [...new Set(reasons)], invalidate };
}

async function stageEvidence(ctx) {
  const { a, path, fsx, stage } = ctx;
  const reasons = [];
  const recs = ctx.recs();
  const intents = intentsOf(recs, stage, ctx);
  const allPods = ctx.pods;
  // A pod that served no mission is still scanned for leakage; nothing to verify only when no pod exists.
  if (intents.length === 0 && allPods.length === 0) return { ok: true, reasons: [] };
  try { ctx.budget(1); } catch { return { ok: false, reasons: ['window-exhausted'] }; }
  let settled;
  try { settled = await collectSettled(ctx, allPods); } catch (e) { return { ok: false, reasons: [e?.code === 'window-exhausted' ? 'window-exhausted' : `logs-unavailable:${e?.code ?? 'error'}`] }; }
  const { events, rawText, late } = settled;
  if (late) { reasons.push('late-event'); appendRecords(path, fsx, [{ type: 'invalidate', stage, attempt: ctx.attempt, reason: 'late-event' }]); }
  const histories = [];
  for (const it of intents) {
    try { histories.push(await ctx.timed(EVIDENCE_CAP_MS, (ms) => a.history.collect({ workflowId: it.workflowId, runId: it.runId, budgetMs: ms }))); } catch (e) {
      reasons.push(e?.code === 'window-exhausted' ? 'window-exhausted' : `history-unavailable:${it.missionId}`);
      if (e?.code === 'window-exhausted') break;
    }
  }
  const v = verifyIntents(intents, histories, events, { queue: ctx.exp.queue, workflowType: ctx.exp.workflowType, podGenerations: ctx.podGenerations });
  reasons.push(...v.reasons);
  const c = activityConcurrency(events);
  reasons.push(...c.reasons);
  const canaries = recs.filter((r) => r.type === 'case-intent' || r.type === 'canary').map((r) => r.canary).filter(Boolean);
  // No canary exists yet for a pod that served nothing: the scan is then vacuous, but the pod is still recorded as scanned.
  const priv = intents.length === 0 && canaries.length === 0 ? { ok: true, hits: 0, reasons: [] } : evaluatePrivacy(rawText, canaries);
  appendRecords(path, fsx, [...allPods.map((p) => activityFence(stage, ctx.attempt, p.uid, events)),
    { type: 'privacy-scan', stage, podUids: allPods.map((p) => p.uid), bytes: rawText.length, hits: priv.hits, ok: priv.ok },
    { type: 'activity-concurrency', stage, max: c.max, ok: c.ok }]);
  if (!priv.ok) reasons.push(...priv.reasons);
  // Final high-water, OOM, restart and CPU-throttle counters, read while the identified pods still exist
  // and after every proof exec of the stage (those execs share the pod cgroup).
  for (const pod of allPods) {
    try {
      const cap = await ctx.timed(30_000, (ms) => a.metrics.capture({ podUid: pod.uid, phase: 'final', durationMs: 0, budgetMs: ms }));
      const res = evaluateMemory(cap, { limitBytes: ctx.before.resources?.limitBytes, requestBytes: ctx.before.resources?.requestBytes, ownerPermitsFallback: ctx.args.ownerPermitsFallback, sampled: false, trend: false });
      appendRecords(path, fsx, [{ type: 'memory', stage, attempt: ctx.attempt, caseId: 'final-high-water', summary: { ...res.detail, stage, caseId: 'final-high-water', ok: res.ok, durationMs: 0 } }]);
      reasons.push(...res.reasons.map((r) => `final-high-water:${r}:${pod.uid}`));
    } catch (e) { reasons.push(e?.code === 'window-exhausted' ? 'window-exhausted' : `final-high-water-unavailable:${pod.uid}:${e?.code ?? 'error'}`); }
  }
  return { ok: reasons.length === 0, reasons: [...new Set(reasons)] };
}

/** Intents of a stage from the journal: client intents + session intents joined to run ids. */
function intentsOf(recs, stage, ctx) {
  const out = [];
  for (const r of recs.filter((x) => x.type === 'case-intent' && x.stage === stage && (x.attempt ?? 1) === ctx.attempt && x.kind !== 'duplicate')) {
    const run = recs.find((x) => x.type === 'case-run' && x.caseId === r.caseId && x.missionId === r.missionId && x.seqKey === r.seqKey);
    if (!run?.temporalRunId) continue;
    out.push({ kind: r.kind, missionId: r.missionId, mission: r.mission, workflowId: ctx.exp.workflowId(r.missionId), runId: run.temporalRunId });
  }
  return out;
}

// -------------------------------------------------------------------- helpers

function newCanary(ctx) { return `canary-${sha256(ctx.a.ids.uuid()).slice(0, 16)}`; }

/** Journal the intent BEFORE the client call; journal the run id BEFORE consuming the result. */
async function submitRecorded(ctx, caseId, seqKey, kind, payload, command = 'submit', uuid = ctx.a.ids.uuid(), recordRun = true) {
  ctx.guard(NORMAL_CALL_MS);
  const canary = newCanary(ctx);
  const text = payload ?? `synthetic proof ${caseId} ${canary}`;
  const body = payload ?? text;
  const m = mission(uuid, body);
  appendRecords(ctx.path, ctx.fsx, [{
    type: 'case-intent', stage: ctx.stage, attempt: ctx.attempt, caseId, seqKey, kind, command, missionId: uuid, mission: m,
    payloadSha256: sha256(body), payloadBytes: Buffer.byteLength(body, 'utf8'), canary: payload ? undefined : canary,
  }]);
  let result;
  try { result = await ctx.a.client.run({ command, uuid, payload: body }); } catch (e) {
    appendRecords(ctx.path, ctx.fsx, [{ type: 'case-run', stage: ctx.stage, attempt: ctx.attempt, caseId, seqKey, missionId: uuid, temporalRunId: null, classification: 'transport-error', code: e?.code ?? e?.id ?? 'error' }]);
    return { uuid, body, result: null, error: e?.code ?? e?.id ?? 'transport-error' };
  }
  if (recordRun) {
    appendRecords(ctx.path, ctx.fsx, [{ type: 'case-run', stage: ctx.stage, attempt: ctx.attempt, caseId, seqKey, missionId: uuid, temporalRunId: result?.runId ?? null, classification: result?.classification ?? null }]);
  }
  return { uuid, body, result, error: null };
}

async function memoryPhase(ctx, caseId, phase, { sampled, trend, durationMs }) {
  ctx.guard((durationMs ?? 0) + 15_000);
  const pods = ctx.pods;
  const reasons = [];
  const details = [];
  for (const pod of pods) {
    const cap = await ctx.a.metrics.capture({ podUid: pod.uid, phase, durationMs: durationMs ?? 0, budgetMs: ctx.budget((durationMs ?? 0) + 15_000) });
    const res = evaluateMemory(cap, {
      limitBytes: ctx.before.resources?.limitBytes, requestBytes: ctx.before.resources?.requestBytes,
      ownerPermitsFallback: ctx.args.ownerPermitsFallback, sampled, trend,
    });
    reasons.push(...res.reasons.map((r) => `${r}:${pod.uid}`));
    details.push(res.detail);
    appendRecords(ctx.path, ctx.fsx, [{ type: 'memory', stage: ctx.stage, caseId, summary: { ...res.detail, stage: ctx.stage, caseId, ok: res.ok, durationMs: durationMs ?? 0 } }]);
  }
  return { reasons, details };
}

const normalCase = (caseId, count) => async (ctx) => {
  const reasons = [];
  const runs = [];
  for (let i = 0; i < count; i += 1) {
    // sequential-30 includes one maximum-size synthetic input (4096 code units)
    const big = count === SEQUENTIAL_COUNT && i === count - 1;
    const payload = big ? `${'x'.repeat(4070)}${newCanary(ctx)}`.slice(0, 4096).padEnd(4096, 'x') : undefined;
    const r = await submitRecorded(ctx, caseId, `${caseId}:${i}`, 'normal', payload);
    if (r.error) { reasons.push(`transport:${r.error}`); break; }
    const bad = evaluateRunResult(r.result, r.uuid, r.body, ctx.exp);
    reasons.push(...bad.map((x) => `${x}:${r.uuid}`));
    if (bad.length > 0) break;
    runs.push({ uuid: r.uuid, runId: r.result.runId });
    if (caseId === 'normal') await captureHistory(ctx, r, reasons);
  }
  if (runs.length !== count && reasons.length === 0) reasons.push('count-mismatch');
  return decide(caseId, reasons, { expected: count, completed: runs.length });
};

async function captureHistory(ctx, r, reasons) {
  try {
    const h = await ctx.timed(EVIDENCE_CAP_MS, (ms) => ctx.a.history.collect({ ...{ workflowId: r.result.workflowId, runId: r.result.runId }, budgetMs: ms }));
    const text = JSON.stringify(h.raw ?? h);
    const bytes = Buffer.byteLength(text);
    const store = bytes <= MAX_STORED_HISTORY_BYTES;
    appendRecords(ctx.path, ctx.fsx, [{ oversized: !store, historyBytes: bytes, type: 'history-capture', stage: ctx.stage, attempt: ctx.attempt, missionId: r.uuid, workflowId: r.result.workflowId, runId: r.result.runId, historySha256: sha256(text), historyJson: store ? text : null }]);
  } catch { reasons.push('history-capture-failed'); }
}

const CASES = {
  async admission(ctx) {
    const res = evaluateAdmission(ctx.before, ctx.exp, ctx.instance);
    const mem = ctx.before.resources;
    const reasons = [...res.reasons];
    if (mem?.limitBytes === LIMIT_BYTES.fallback && !ctx.args.ownerPermitsFallback) reasons.push('fallback-without-owner-permission');
    // The one authorized repeat exists only to run the fallback profile; a plain retry of lean is not allowed.
    if (ctx.repeat && mem?.limitBytes !== LIMIT_BYTES.fallback) reasons.push('repeat-requires-fallback-profile');
    return decide('admission', reasons, { pods: ctx.pods.map((p) => p.uid) }, false);
  },
  'lean-cold-1': async (ctx) => {
    const m = await memoryPhase(ctx, 'lean-cold-1', 'cold', { sampled: false });
    return decide('lean-cold-1', m.reasons, { phases: m.details }, false);
  },
  normal: normalCase('normal', 1),
  async duplicate(ctx) {
    const recs = ctx.recs();
    const orig = recs.find((r) => r.type === 'case-intent' && r.caseId === 'normal' && (r.attempt ?? 1) === ctx.attempt);
    const run = recs.find((r) => r.type === 'case-run' && r.caseId === 'normal' && (r.attempt ?? 1) === ctx.attempt);
    if (!orig || !run?.temporalRunId) return fail('duplicate', ['original-run-missing'], {}, false);
    const wf = ctx.exp.workflowId(orig.missionId);
    const reasons = [];
    const before = await ctx.timed(EVIDENCE_CAP_MS, (ms) => ctx.a.history.collect({ ...{ workflowId: wf, runId: run.temporalRunId }, budgetMs: ms }));
    const body = orig.mission.input;
    const dup = await submitRecorded(ctx, 'duplicate', 'duplicate:resubmit', 'duplicate', body, 'submit', orig.missionId, true);
    if (dup.error || !['duplicate', 'refused', 'mismatch'].includes(dup.result?.classification)) reasons.push(`resubmit:${dup.error ?? dup.result?.classification}`);
    const same = await submitRecorded(ctx, 'duplicate', 'duplicate:reconcile', 'duplicate', body, 'reconcile', orig.missionId, true);
    if (same.error || same.result?.classification !== 'completed' || same.result?.runId !== run.temporalRunId) reasons.push('reconcile-not-exact-run');
    const changed = await submitRecorded(ctx, 'duplicate', 'duplicate:changed', 'duplicate', `${body} changed`, 'reconcile', orig.missionId, true);
    if (changed.error || !['mismatch', 'refused'].includes(changed.result?.classification)) reasons.push(`changed-payload:${changed.error ?? changed.result?.classification}`);
    const after = await ctx.timed(EVIDENCE_CAP_MS, (ms) => ctx.a.history.collect({ ...{ workflowId: wf, runId: run.temporalRunId }, budgetMs: ms }));
    if (!isDeepStrictEqual(before, after)) reasons.push('original-history-changed');
    if (after.executions !== 1) reasons.push('additional-native-run');
    return decide('duplicate', reasons, { original: orig.missionId });
  },
  async malformed(ctx) {
    const missionId = ctx.a.ids.uuid();
    const seqKey = 'malformed:max-steps-2';
    appendRecords(ctx.path, ctx.fsx, [{ type: 'case-intent', stage: ctx.stage, attempt: ctx.attempt, caseId: 'malformed', seqKey, kind: 'malformed', command: 'malformed', missionId, mission: { caseId: 'max-steps-2' }, canary: null }]);
    ctx.guard(PROOF_SESSION_MS);
    const run = (ctx.a.sessions?.malformed ?? runMalformedSession);
    const res = await run({
      journal: { path: ctx.path, fs: ctx.fsx }, runId: ctx.runId, caseId: 'max-steps-2', missionId, slot: ctx.slot,
      deps: ctx.a.sessionDeps ?? {}, requirePrefix: (recs) => hasOpenStage(recs, ctx.stage), attempt: ctx.attempt,
    });
    const ack = res?.acks?.[0];
    appendRecords(ctx.path, ctx.fsx, [{ type: 'case-run', stage: ctx.stage, attempt: ctx.attempt, caseId: 'malformed', seqKey, missionId, temporalRunId: ack?.temporalRunId ?? null, classification: res?.ok ? 'denied' : 'unknown' }]);
    const reasons = [];
    if (res?.ok !== true) reasons.push(`session:${res?.reason ?? 'failed'}`);
    if (ack && res?.ok) {
      const h = await ctx.timed(EVIDENCE_CAP_MS, (ms) => ctx.a.history.collect({ ...{ workflowId: ctx.exp.workflowId(missionId), runId: ack.temporalRunId }, budgetMs: ms }));
      if (h.schedules.length !== 0) reasons.push('malformed-scheduled-activity');
    }
    return decide('malformed', reasons, { missionId });
  },
  async idle(ctx) {
    const m = await memoryPhase(ctx, 'idle', 'idle', { sampled: true, trend: false, durationMs: 60_000 });
    return decide('idle', m.reasons, { phases: m.details }, false);
  },
  'sequential-30': async (ctx) => {
    const r = await normalCase('sequential-30', SEQUENTIAL_COUNT)(ctx);
    if (r.outcome !== 'PASS') return r;
    const m = await memoryPhase(ctx, 'sequential-30', 'sequential', { sampled: false });
    return decide('sequential-30', m.reasons, { ...r.detail, phases: m.details });
  },
  async 'burst-5'(ctx) {
    const missions = Array.from({ length: BURST_COUNT }, () => { const id = ctx.a.ids.uuid(); return mission(id, `synthetic proof burst ${newCanary(ctx)}`); });
    // canaries for the burst are the inputs' tokens; recorded with the session intent
    appendRecords(ctx.path, ctx.fsx, missions.map((m, i) => ({ type: 'case-intent', stage: ctx.stage, attempt: ctx.attempt, caseId: 'burst-5', seqKey: `burst:${i}`, kind: 'normal', command: 'burst', missionId: m.missionId, mission: m, canary: m.input.split(' ').pop() })));
    ctx.guard(PROOF_SESSION_MS);
    const run = (ctx.a.sessions?.burst ?? runBurstSession);
    const res = await run({
      journal: { path: ctx.path, fs: ctx.fsx }, runId: ctx.runId, missions, slot: ctx.slot,
      deps: ctx.a.sessionDeps ?? {}, requirePrefix: (recs) => hasOpenStage(recs, ctx.stage), attempt: ctx.attempt,
    });
    const reasons = [];
    const acks = res?.acks ?? [];
    appendRecords(ctx.path, ctx.fsx, missions.map((m, i) => ({ type: 'case-run', stage: ctx.stage, attempt: ctx.attempt, caseId: 'burst-5', seqKey: `burst:${i}`, missionId: m.missionId, temporalRunId: acks.find((x) => x.missionId === m.missionId)?.temporalRunId ?? null, classification: res?.ok ? 'completed' : 'unknown' })));
    if (res?.ok !== true) reasons.push(`session:${res?.reason ?? 'failed'}`);
    if (acks.length !== BURST_COUNT) reasons.push('acks-incomplete');
    if (res?.confirmed?.length !== BURST_COUNT) reasons.push('confirms-incomplete');
    if (res?.outcomes?.length !== BURST_COUNT || res.outcomes.some((o) => o.classification !== 'completed')) reasons.push('outcomes-incomplete');
    if (new Set(acks.map((x) => x.temporalRunId)).size !== acks.length) reasons.push('run-id-duplicate');
    if (reasons.length === 0) {
      const m = await memoryPhase(ctx, 'burst-5', 'burst', { sampled: false });
      reasons.push(...m.reasons);
    }
    return decide('burst-5', reasons, { acked: acks.length, unknown: res?.unknown ?? [] });
  },
  async 'post-idle'(ctx) {
    const m = await memoryPhase(ctx, 'post-idle', 'post-idle', { sampled: true, trend: true, durationMs: 60_000 });
    return decide('post-idle', m.reasons, { phases: m.details }, false);
  },
  async replay(ctx) {
    const recs = ctx.recs();
    const cap = [...recs].reverse().find((r) => r.type === 'history-capture');
    if (!cap) return fail('replay', ['history-not-captured'], {}, false);
    if (cap.oversized === true) return fail('replay', ['history-oversized'], { historyBytes: cap.historyBytes ?? null }, false);
    if (typeof cap.historyJson !== 'string' || cap.historyJson.length === 0) return fail('replay', ['history-not-captured'], {}, false);
    if (sha256(cap.historyJson) !== cap.historySha256) return fail('replay', ['history-hash-mismatch'], {}, false);
    const reasons = [];
    reasons.push(...parkCustodyReasons(ctx.before));
    const imageId = await ctx.a.replay.imageId(ctx.exp.imageRef);
    if (imageId !== ctx.exp.imageId) reasons.push('image-id-mismatch');
    if (reasons.length > 0) return fail('replay', reasons, {}, false);
    let command = buildReplayCommand({ imageRef: ctx.exp.imageRef, imageId, memoryBound: ctx.exp.replayMemoryBound, expectBundleSha256: ctx.exp.bundleSha256 });
    let run;
    try { command = Object.freeze({ ...command, timeoutMs: Math.min(command.timeoutMs, ctx.budget(REPLAY_BOUND_MS)) }); ctx.guard(command.timeoutMs); } catch (e) { return fail('replay', [`typed-error:${e.code}`], {}, false); }
    try { run = await ctx.a.replay.run({ command, stdin: cap.historyJson }); } catch (e) { return fail('replay', [`replay-adapter:${e?.code ?? 'error'}`], {}, false); }
    const bad = evaluateReplay(run, { workflowId: cap.workflowId }, ctx.exp);
    return decide('replay', bad, { durationMs: run?.durationMs ?? null }, false);
  },
  async replacement(ctx) {
    const recs = ctx.recs();
    const leanBegin = [...recs].reverse().find((r) => r.type === 'stage-begin' && r.stage === 'lean');
    const oldUids = (leanBegin?.fence?.pods ?? []).map((p) => p.uid);
    const reasons = [...identityReasons(ctx)];
    if (ctx.pods.length !== 1) reasons.push('replica-count');
    if (ctx.pods.some((p) => oldUids.includes(p.uid))) reasons.push('pod-uid-not-new');
    if (ctx.before.image?.ref !== ctx.exp.imageRef || ctx.before.bundleSha256 !== ctx.exp.bundleSha256) reasons.push('not-same-frozen-image');
    if (ctx.pods.some((p) => p.ready !== true)) reasons.push('not-ready');
    if (!recs.some((r) => r.type === 'shutdown-observed' && oldUids.includes(r.podUid) && r.ok)) reasons.push('prior-shutdown-unverified');
    if (reasons.length === 0) {
      const r = await submitRecorded(ctx, 'replacement', 'replacement:0', 'normal');
      if (r.error) reasons.push(`transport:${r.error}`);
      else reasons.push(...evaluateRunResult(r.result, r.uuid, r.body, ctx.exp));
    }
    return decide('replacement', reasons, { newPods: ctx.pods.map((p) => p.uid) });
  },
  async 'lean-cold-2'(ctx) {
    const m = await memoryPhase(ctx, 'lean-cold-2', 'cold-2', { sampled: true, trend: false, durationMs: 60_000 });
    return decide('lean-cold-2', m.reasons, { phases: m.details });
  },
  async 'two-replicas'(ctx) {
    if (ctx.before.capacity?.twoReplicas === 'not-admitted') return notRun('two-replicas', 'capacity-not-admitted');
    const reasons = [...identityReasons(ctx)];
    const uids = ctx.pods.map((p) => p.uid);
    if (ctx.pods.length !== 2 || new Set(uids).size !== 2) reasons.push('two-distinct-pods-required');
    if (ctx.pods.some((p) => p.ready !== true)) reasons.push('not-ready');
    if (ctx.before.image?.ref !== ctx.exp.imageRef || ctx.before.bundleSha256 !== ctx.exp.bundleSha256) reasons.push('not-same-frozen-image');
    if (reasons.length === 0) {
      for (let i = 0; i < 4; i += 1) {
        const r = await submitRecorded(ctx, 'two-replicas', `two:${i}`, 'normal');
        if (r.error) { reasons.push(`transport:${r.error}`); break; }
        const bad = evaluateRunResult(r.result, r.uuid, r.body, ctx.exp);
        reasons.push(...bad);
        if (bad.length) break;
      }
      const m = await memoryPhase(ctx, 'two-replicas', 'two', { sampled: false });
      reasons.push(...m.reasons);
    }
    return decide('two-replicas', reasons, { pods: uids });
  },
  async 'one-after-two'(ctx) {
    const recs = ctx.recs();
    const two = recs.find((r) => r.type === 'case' && r.caseId === 'two-replicas');
    if (two?.outcome === 'NOT RUN') return notRun('one-after-two', 'two-replicas-not-run');
    const twoBegin = recs.find((r) => r.type === 'stage-begin' && r.stage === 'two');
    const oldUids = (twoBegin?.fence?.pods ?? []).map((p) => p.uid);
    const reasons = [...identityReasons(ctx)];
    if (ctx.pods.length !== 1 || ctx.pods[0].ready !== true) reasons.push('single-ready-pod-required');
    if (ctx.pods.some((p) => oldUids.includes(p.uid))) reasons.push('pod-uid-not-new');
    for (const uid of oldUids) if (!recs.some((r) => r.type === 'shutdown-observed' && r.podUid === uid && r.ok)) reasons.push(`old-poller-not-quiesced:${uid}`);
    if (reasons.length === 0) {
      const r = await submitRecorded(ctx, 'one-after-two', 'one:0', 'normal');
      if (r.error) reasons.push(`transport:${r.error}`);
      else reasons.push(...evaluateRunResult(r.result, r.uuid, r.body, ctx.exp));
      const m = await memoryPhase(ctx, 'one-after-two', 'one', { sampled: false });
      reasons.push(...m.reasons);
    }
    return decide('one-after-two', reasons, {});
  },
  async shutdown(ctx) {
    const recs = ctx.recs();
    const served = new Set(recs.filter((r) => r.type === 'stage-begin').flatMap((r) => (r.fence.pods ?? []).map((p) => p.uid)));
    const seen = recs.filter((r) => r.type === 'shutdown-observed');
    const reasons = [];
    if (served.size === 0) reasons.push('no-pods-recorded');
    for (const uid of served) {
      const rows = seen.filter((r) => r.podUid === uid);
      if (rows.length === 0) reasons.push(`shutdown-unobserved:${uid}`);
      else if (rows.length > 1) reasons.push(`shutdown-duplicate:${uid}`);
      else if (!rows[0].ok) reasons.push(...rows[0].reasons.map((x) => `${x}:${uid}`));
    }
    return decide('shutdown', reasons, { pods: [...served] }, false);
  },
  async privacy(ctx) {
    const recs = ctx.recs();
    const served = new Set(recs.filter((r) => r.type === 'stage-begin').flatMap((r) => (r.fence.pods ?? []).map((p) => p.uid)));
    const reasons = [];
    if (!recs.some((r) => r.canary)) reasons.push('canaries-missing');
    // Final full coverage: every journaled served Pod stream (including one that served nothing), complete and retained.
    const canaries = recs.filter((r) => r.type === 'case-intent' || r.type === 'canary').map((r) => r.canary).filter(Boolean);
    const uids = [...served];
    let final = null;
    try { final = await ctx.timed(60_000, (ms) => ctx.a.logs.collect({ podUids: uids, budgetMs: ms, retainedOnly: true })); } catch (e) {
      if (e?.code === 'window-exhausted') ctx.exhausted = true;
      reasons.push(`final-retained-unavailable:${e?.code ?? e?.id ?? 'error'}`);
    }
    if (final) {
      const per = Array.isArray(final.perUid) ? final.perUid : [];
      const texts = [];
      for (const uid of uids) {
        const row = per.filter((x) => x?.uid === uid);
        if (row.length !== 1 || typeof row[0].text !== 'string') { reasons.push(`final-stream-missing:${uid}`); continue; }
        if (row[0].custody !== 'running') reasons.push(`final-custody:${String(row[0].custody)}:${uid}`);
        texts.push(row[0].text);
      }
      const raw = texts.join('\n');
      const priv = evaluatePrivacy(raw, canaries);
      appendRecords(ctx.path, ctx.fsx, [{ type: 'privacy-scan', stage: ctx.stage, final: true, podUids: uids, bytes: raw.length, hits: priv.hits, ok: priv.ok && texts.length === uids.length }]);
      if (!priv.ok) reasons.push(...priv.reasons);
      const act = finalActivityCheck(recs, final.events ?? []);
      reasons.push(...act.reasons);
      if (act.invalidate.length > 0) appendRecords(ctx.path, ctx.fsx, act.invalidate.map((i) => ({ type: 'invalidate', ...i })));
    }
    const scans = ctx.recs().filter((r) => r.type === 'privacy-scan');
    for (const uid of served) if (!scans.some((s) => s.podUids.includes(uid))) reasons.push(`pod-not-scanned:${uid}`);
    for (const s of scans) if (s.ok !== true) reasons.push(`canary-in-logs:${s.stage}${s.final ? ':final' : ''}`);
    return decide('privacy', [...new Set(reasons)], { scans: scans.length }, false);
  },
  async cleanup(ctx) {
    const o = ctx.before;
    const recs = ctx.recs();
    const reasons = [];
    if (o.replicas !== 0 || (o.pods ?? []).length !== 0) reasons.push('replicas-not-zero');
    if (o.optionalRecord?.uidRetained !== true) reasons.push('optional-uid-not-retained');
    if (o.tenantsRetained !== true) reasons.push('tenant-state-unverified');
    if (o.custody?.pending !== false || o.custody?.lockHeld !== false) reasons.push('custody-uncertain');
    if (o.owned?.processesStopped !== true) reasons.push('owned-processes-running');
    for (const r of recs.filter((x) => x.type === 'case-intent')) {
      if (!recs.some((x) => x.type === 'case-run' && x.missionId === r.missionId && x.seqKey === r.seqKey)) reasons.push(`intent-unanswered:${r.missionId}`);
    }
    if (recs.some((r) => r.type === 'invalidate')) reasons.push('late-event-invalidation');
    return decide('cleanup', reasons, {}, false);
  },
};

/** The stage is open when its begin is the latest control record (an earlier halted attempt has its own end). */
/** Same tenant, immutable artifact, bundle and Temporal identity as the journaled first admission. */
function identityReasons(ctx) {
  return evaluateAdmission(ctx.before, ctx.exp, ctx.instance).reasons;
}

/** Replay needs actual owner park custody, not merely an absence of pods. */
export function parkCustodyReasons(b) {
  const r = [];
  if ((b.pods ?? []).length !== 0 || b.replicas !== 0) r.push('slot-not-parked');
  if (b.parked?.verdict !== 'parked') r.push(`park-verdict:${b.parked?.verdict ?? 'missing'}`);
  if (b.parked?.deploymentUidMatches !== true || b.optionalRecord?.uidRetained !== true) r.push('optional-deployment-uid-not-retained');
  if (b.owned?.processesStopped !== true) r.push('owned-processes-running');
  if (b.custody?.pending !== false || b.custody?.lockHeld !== false) r.push('custody-uncertain');
  return r;
}

function hasOpenStage(records, stage) {
  const ctl = records.filter((r) => r.type === 'stage-begin' || r.type === 'stage-end');
  const last = ctl[ctl.length - 1];
  return last?.type === 'stage-begin' && last.stage === stage;
}

// ------------------------------------------------------------------------ CLI

/** Native adapters (kubectl/docker/owner seams) live in qualification-native.mjs; loaded only when the CLI runs. */
export async function createNativeAdapters(args) {
  const native = await import('./qualification-native.mjs');
  return native.createNativeAdapters(args);
}

export async function main(argv, adapterFactory = createNativeAdapters) {
  let args;
  try { args = parseArgs(argv); } catch (e) { return { exitCode: 2, line: JSON.stringify({ refused: e.code ?? 'error' }) }; }
  try {
    const adapters = await adapterFactory(args);
    const res = await runStage({ args, adapters });
    const outcomes = Object.fromEntries(res.cases.map((c) => [c.caseId, c.outcome]));
    return { exitCode: res.stageEnd.halt ? 1 : 0, line: JSON.stringify({ stage: args.stage, outcomes, halt: res.stageEnd.halt, overall: res.receipt?.overall ?? null }) };
  } catch (e) {
    return { exitCode: 1, line: JSON.stringify({ refused: e.code ?? e.id ?? 'error' }) };
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).then((r) => { process.stdout.write(`${r.line}\n`); process.exitCode = r.exitCode; });
}
