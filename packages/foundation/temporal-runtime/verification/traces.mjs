import { randomBytes } from 'node:crypto';

/**
 * Test-only bounded trace tooling (DE-E1-02 T04). Not a runtime export; never imported by Workflow code.
 * Physical observations are stamped where they are actually captured; spans are derived afterwards from the raw
 * observations and client/lifecycle boundary records, then compared with a static required-case table.
 */

export const TRACE_ENDPOINT = 'http://127.0.0.1:14318/v1/traces';
export const QUERY_ENDPOINT = 'http://127.0.0.1:13200/api/traces/';
export const SCOPE_NAME = 'offscreen.operational.v1';
export const RESOURCE = Object.freeze({
  'service.name': 'offscreen-agent-poc',
  'service.namespace': 'offscreen',
  'deployment.environment.name': 'development',
});
export const LIMITS = Object.freeze({
  spansPerTrace: 256,
  bytesPerTrace: 256 * 1024,
  bytesPerSpan: 16 * 1024,
  exportMs: 2000,
  queryRequestMs: 2000,
  queryTotalMs: 30_000,
  queryPollMs: 500,
});
export const SPAN_NAMES = Object.freeze([
  'execution.probe.start',
  'execution.probe.activity',
  'execution.probe.wait',
  'execution.probe.result',
  'execution.probe.duplicate',
  'execution.agent.start',
  'execution.agent.model',
  'execution.agent.tool',
  'execution.agent.wait',
  'execution.agent.result',
  'execution.worker.stop',
  'execution.worker.start',
]);
export const OUTCOMES = Object.freeze(['ok', 'error', 'cancelled']);
const ATTRIBUTE_KEYS = Object.freeze(['offscreen.run', 'offscreen.outcome', 'offscreen.candidate', 'offscreen.retry']);
const SPAN_INPUT_KEYS = Object.freeze(['traceId', 'spanId', 'name', 'run', 'startNs', 'endNs', 'outcome', 'candidate', 'retry']);
const HEX16 = /^[0-9a-f]{16}$/;
const HEX32 = /^[0-9a-f]{32}$/;
const NS = /^[0-9]{1,20}$/;

const P = (name, outcome, retry, generation = 1) => ({ source: 'physical', name, outcome, retry, generation });
const B = (key, name, outcome) => ({ source: 'boundary', key, name, outcome });

/** Static required traced cases. Not derived from emitted spans. */
export const REQUIRED_CASES = Object.freeze([
  {
    name: 'plain-normal', suite: 'probe', candidate: undefined, activityIds: 'distinct', count: 3,
    entries: [B('start', 'execution.probe.start', 'ok'), P('execution.probe.activity', 'ok', 0), B('result', 'execution.probe.result', 'ok')],
  },
  {
    name: 'plain-retry', suite: 'probe', candidate: undefined, activityIds: 'same', count: 4,
    entries: [
      B('start', 'execution.probe.start', 'ok'),
      P('execution.probe.activity', 'error', 0),
      P('execution.probe.activity', 'ok', 1),
      B('result', 'execution.probe.result', 'ok'),
    ],
  },
  {
    name: 'plain-replacement', suite: 'probe', candidate: undefined, activityIds: 'distinct', count: 8,
    entries: [
      B('start', 'execution.probe.start', 'ok'),
      P('execution.probe.activity', 'ok', 0),
      B('wait', 'execution.probe.wait', 'ok'),
      B('worker.stop', 'execution.worker.stop', 'ok'),
      B('worker.start', 'execution.worker.start', 'ok'),
      B('result', 'execution.probe.result', 'ok'),
      B('duplicate.active', 'execution.probe.duplicate', 'error'),
      B('duplicate.closed', 'execution.probe.duplicate', 'error'),
    ],
  },
  {
    name: 'researcher-tool', suite: 'agent', candidate: 'vercel', activityIds: 'distinct', count: 5,
    entries: [
      B('start', 'execution.agent.start', 'ok'),
      P('execution.agent.model', 'ok', 0),
      P('execution.agent.model', 'ok', 0),
      P('execution.agent.tool', 'ok', 0),
      B('result', 'execution.agent.result', 'ok'),
    ],
  },
  {
    name: 'fresh-worker', suite: 'agent', candidate: 'vercel', activityIds: 'distinct', count: 8,
    entries: [
      B('start', 'execution.agent.start', 'ok'),
      P('execution.agent.model', 'ok', 0, 1),
      P('execution.agent.model', 'ok', 0, 2),
      P('execution.agent.tool', 'ok', 0, 1),
      B('wait', 'execution.agent.wait', 'ok'),
      B('worker.stop', 'execution.worker.stop', 'ok'),
      B('worker.start', 'execution.worker.start', 'ok'),
      B('result', 'execution.agent.result', 'ok'),
    ],
  },
]);
export const EXPORTER_NEGATIVE_CASE = Object.freeze({ ...REQUIRED_CASES[0], name: 'exporter-negative' });
export const REQUIRED_SPAN_TOTAL = REQUIRED_CASES.reduce((sum, item) => sum + item.count, 0);

const PHYSICAL_KINDS = {
  probe: { name: 'execution.probe.activity', start: 'start', terminals: { completed: 'ok', failed: 'error' } },
  model: { name: 'execution.agent.model', start: 'started', terminals: { completed: 'ok', failed: 'error', aborted: 'cancelled' } },
  tool: { name: 'execution.agent.tool', start: 'admitted', terminals: { completed: 'ok', failed: 'error' } },
};

export const hex = (bytes) => randomBytes(bytes).toString('hex');
function nonzeroHex(bytes) {
  for (;;) {
    const value = hex(bytes);
    if (/[1-9a-f]/.test(value)) return value;
  }
}
export const nowNs = (clock = Date.now) => (BigInt(clock()) * 1_000_000n).toString();

function fail(message) {
  return new Error(message);
}

/** Bounded enum for a native result error; never the raw error. */
export function outcomeOfError(error) {
  const name = String(error?.name ?? '');
  return /Cancel/i.test(name) || error?.cause?.name === 'CancelledFailure' ? 'cancelled' : 'error';
}

/** Strict fixed-name constructor: unknown/extra keys are rejected, never dropped. */
export function buildSpan(input) {
  const extra = Object.keys(input ?? {}).filter((key) => !SPAN_INPUT_KEYS.includes(key));
  if (extra.length > 0) throw fail('span-extra-key');
  if (!HEX32.test(input.traceId ?? '') || !/[1-9a-f]/.test(input.traceId)) throw fail('span-trace-id');
  if (!HEX16.test(input.spanId ?? '') || !/[1-9a-f]/.test(input.spanId)) throw fail('span-id');
  if (!SPAN_NAMES.includes(input.name)) throw fail('span-name');
  if (!HEX16.test(input.run ?? '')) throw fail('span-run');
  if (!OUTCOMES.includes(input.outcome)) throw fail('span-outcome');
  if (input.candidate !== undefined && input.candidate !== 'vercel') throw fail('span-candidate');
  if (input.retry !== undefined && !(Number.isInteger(input.retry) && input.retry >= 0 && input.retry <= 32)) throw fail('span-retry');
  if (!NS.test(String(input.startNs ?? '')) || !NS.test(String(input.endNs ?? ''))) throw fail('span-time');
  if (BigInt(input.endNs) < BigInt(input.startNs)) throw fail('span-time-order');
  const attributes = [
    { key: 'offscreen.run', value: { stringValue: input.run } },
    { key: 'offscreen.outcome', value: { stringValue: input.outcome } },
  ];
  if (input.candidate !== undefined) attributes.push({ key: 'offscreen.candidate', value: { stringValue: input.candidate } });
  if (input.retry !== undefined) attributes.push({ key: 'offscreen.retry', value: { intValue: String(input.retry) } });
  const span = {
    traceId: input.traceId,
    spanId: input.spanId,
    name: input.name,
    kind: 1,
    startTimeUnixNano: String(input.startNs),
    endTimeUnixNano: String(input.endNs),
    attributes,
  };
  if (Buffer.byteLength(JSON.stringify(span)) > LIMITS.bytesPerSpan) throw fail('span-too-large');
  return span;
}

export function buildOtlp(spans) {
  return {
    resourceSpans: [
      {
        resource: { attributes: Object.entries(RESOURCE).map(([key, value]) => ({ key, value: { stringValue: value } })) },
        scopeSpans: [{ scope: { name: SCOPE_NAME }, spans }],
      },
    ],
  };
}

/** Pair raw physical observations for exactly one execution; incomplete observations stay separate. */
export function pairPhysical(raw, execution) {
  const groups = new Map();
  const incomplete = [];
  for (const item of raw ?? []) {
    if (item?.workflowId !== execution.workflowId) continue;
    if (item.runId !== execution.runId) {
      if (item.runId === null || item.runId === undefined) incomplete.push({ reason: 'missing-run-identity', kind: item.kind });
      continue; // another run is never borrowed
    }
    const spec = PHYSICAL_KINDS[item.kind];
    const known = spec && (item.phase === spec.start || item.phase in spec.terminals);
    if (!known) {
      incomplete.push({ reason: 'unknown-phase', kind: String(item.kind), phase: String(item.phase) });
      continue;
    }
    if (typeof item.activityId !== 'string' || !Number.isInteger(item.attempt) || !Number.isInteger(item.workerGeneration) || !NS.test(String(item.atNs ?? ''))) {
      incomplete.push({ reason: 'missing-identity', kind: item.kind, phase: item.phase });
      continue;
    }
    const key = `${item.kind}|${item.activityId}|${item.attempt}|${item.workerGeneration}`;
    if (!groups.has(key)) groups.set(key, { kind: item.kind, activityId: item.activityId, attempt: item.attempt, generation: item.workerGeneration, starts: [], terminals: [] });
    const group = groups.get(key);
    (item.phase === spec.start ? group.starts : group.terminals).push(item);
  }
  const pairs = [];
  for (const [key, group] of groups) {
    const spec = PHYSICAL_KINDS[group.kind];
    if (group.starts.length !== 1 || group.terminals.length !== 1) {
      incomplete.push({ reason: group.starts.length > 1 || group.terminals.length > 1 ? 'duplicate-observation' : group.starts.length === 0 ? 'unmatched-terminal' : 'unmatched-start', key });
      continue;
    }
    const [start] = group.starts;
    const [end] = group.terminals;
    if (BigInt(end.atNs) < BigInt(start.atNs)) {
      incomplete.push({ reason: 'terminal-before-start', key });
      continue;
    }
    pairs.push({
      key: `p:${key}`,
      name: spec.name,
      kind: group.kind,
      activityId: group.activityId,
      attempt: group.attempt,
      generation: group.generation,
      retry: group.attempt - 1,
      outcome: spec.terminals[end.phase],
      startNs: start.atNs,
      endNs: end.atNs,
    });
  }
  pairs.sort((a, b) => (BigInt(a.startNs) < BigInt(b.startNs) ? -1 : BigInt(a.startNs) > BigInt(b.startNs) ? 1 : a.key.localeCompare(b.key)));
  return { pairs, incomplete };
}

/** Compare derived observations with the static table (not with whatever the exporter built). */
export function compareToTable(spec, pairs, boundaries) {
  const failures = [];
  if (!spec || !Array.isArray(spec.entries) || spec.entries.length === 0) return ['empty-expected-set'];
  const wantedPhysical = spec.entries.filter((entry) => entry.source === 'physical');
  const wantedBoundary = spec.entries.filter((entry) => entry.source === 'boundary');
  const canon = (name, outcome, retry, generation) => `${name}|${outcome}|${retry}|${generation}`;
  const wantedKeys = wantedPhysical.map((e) => canon(e.name, e.outcome, e.retry, e.generation)).sort();
  const gotKeys = pairs.map((p) => canon(p.name, p.outcome, p.retry, p.generation)).sort();
  if (JSON.stringify(wantedKeys) !== JSON.stringify(gotKeys)) failures.push('physical-multiset-mismatch');
  for (const kind of new Set(wantedPhysical.map((e) => e.name))) {
    if (!pairs.some((p) => p.name === kind)) failures.push(`missing-kind:${kind}`);
  }
  const ids = pairs.map((p) => p.activityId);
  const uniqueIds = new Set(ids);
  if (spec.activityIds === 'distinct' && uniqueIds.size !== ids.length) failures.push('activity-id-reused');
  if (spec.activityIds === 'same' && uniqueIds.size !== 1) failures.push('activity-id-not-shared');
  const seen = new Set();
  for (const record of boundaries) {
    if (seen.has(record.key)) failures.push(`duplicate-boundary:${record.key}`);
    seen.add(record.key);
  }
  for (const entry of wantedBoundary) {
    const record = boundaries.find((item) => item.key === entry.key);
    if (!record) failures.push(`missing-boundary:${entry.key}`);
    else if (record.name !== entry.name || record.outcome !== entry.outcome) failures.push(`boundary-mismatch:${entry.key}`);
  }
  for (const record of boundaries) {
    if (!wantedBoundary.some((entry) => entry.key === record.key)) failures.push(`unexpected-boundary:${record.key}`);
  }
  if (pairs.length + wantedBoundary.length !== spec.count) failures.push('span-count-table');
  return failures;
}

function bounded(text) {
  return String(text).slice(0, 120);
}

/**
 * One trace session per owning suite. `stamp` timestamps and independently records every physical observation at
 * capture time; `finalize` seals at quiescence. Telemetry faults are separate from native results.
 */
export function createTraceSession(options = {}) {
  const clock = options.clock ?? Date.now;
  const required = options.cases ?? REQUIRED_CASES;
  const state = { raw: [], cases: new Map(), sealed: false, lateAfterSeal: 0, receipt: null };
  const stampNow = () => nowNs(clock);

  function caseRecord(name) {
    if (!state.cases.has(name)) {
      state.cases.set(name, { name, traceId: nonzeroHex(16), run: nonzeroHex(8), workflowId: undefined, runId: undefined, boundaries: [] });
    }
    return state.cases.get(name);
  }

  const session = {
    stamp(item) {
      const stamped = { ...item, atNs: stampNow() };
      if (state.sealed) state.lateAfterSeal += 1;
      else state.raw.push({ ...stamped });
      return stamped;
    },
    openCase: (name) => caseRecord(name),
    bindCase(name, execution) {
      const record = caseRecord(name);
      if (record.workflowId !== undefined && (record.workflowId !== execution.workflowId || record.runId !== execution.runId)) {
        record.conflict = true;
      }
      record.workflowId = execution.workflowId;
      record.runId = execution.runId;
    },
    mark(name, key, spanName, startNs, endNs, outcome) {
      if (state.sealed) {
        state.lateAfterSeal += 1;
        return;
      }
      caseRecord(name).boundaries.push({ key, name: spanName, startNs, endNs, outcome });
    },
    /** Time one real client/lifecycle operation; result/error propagate unchanged. */
    async timed(name, key, spanName, operation, classify = outcomeOfError) {
      const startNs = stampNow();
      try {
        const value = await operation();
        session.mark(name, key, spanName, startNs, stampNow(), 'ok');
        return value;
      } catch (error) {
        session.mark(name, key, spanName, startNs, stampNow(), classify(error));
        throw error;
      }
    },
    sealed: () => state.sealed,
    lateAfterSeal: () => state.lateAfterSeal,
    rawCount: () => state.raw.length,
    /**
     * Seal once at suite quiescence. `buckets` are the consumer's own generation buckets; the independent session
     * record must agree with them exactly. Returns one receipt per required case of this suite.
     */
    finalize({ quiescent, buckets = [], diagnostics = [] }) {
      if (state.receipt) return state.receipt;
      state.sealed = true;
      const consumerRaw = buckets.flat();
      const cases = [];
      for (const spec of required) {
        const failures = [];
        const record = state.cases.get(spec.name);
        if (!quiescent) failures.push('quiescence-not-established');
        let spans = [];
        let incomplete = [];
        let traceId;
        let run;
        let execution;
        let observationKeys = [];
        let selectedObservations = 0;
        if (!record || record.workflowId === undefined || record.runId === undefined) {
          failures.push('case-missing');
        } else {
          traceId = record.traceId;
          run = record.run;
          if (record.conflict) failures.push('run-identity-conflict');
          execution = { workflowId: record.workflowId, runId: record.runId };
          const mine = (item) => item.workflowId === execution.workflowId && item.runId === execution.runId;
          const independent = state.raw.filter(mine);
          const owned = consumerRaw.filter(mine);
          if (independent.length !== owned.length) failures.push('raw-count-mismatch');
          const paired = pairPhysical(owned, execution);
          incomplete = paired.incomplete;
          selectedObservations = owned.length;
          observationKeys = paired.pairs.map((pair) => pair.key);
          if (incomplete.length > 0) failures.push('incomplete-observations');
          failures.push(...compareToTable(spec, paired.pairs, record.boundaries));
          const items = [
            ...paired.pairs.map((pair) => ({ key: pair.key, name: pair.name, startNs: pair.startNs, endNs: pair.endNs, outcome: pair.outcome, retry: pair.retry })),
            ...record.boundaries.map((b) => ({ key: `b:${b.key}`, name: b.name, startNs: b.startNs, endNs: b.endNs, outcome: b.outcome })),
          ];
          const spanIds = new Map();
          try {
            for (const item of items) {
              let spanId;
              do spanId = nonzeroHex(8); while ([...spanIds.values()].includes(spanId));
              spanIds.set(item.key, spanId);
              spans.push({
                key: item.key,
                span: buildSpan({
                  traceId, spanId, name: item.name, run, startNs: item.startNs, endNs: item.endNs, outcome: item.outcome,
                  ...(spec.candidate ? { candidate: spec.candidate } : {}),
                  ...(item.retry === undefined ? {} : { retry: item.retry }),
                }),
              });
            }
          } catch (error) {
            failures.push(`span-construction:${bounded(error.message)}`);
            spans = [];
          }
          if (spans.length !== spec.count) failures.push('span-count');
        }
        cases.push({ name: spec.name, suite: spec.suite, traceId, run, execution, observationKeys, selectedObservations, expected: spec.count, spans, incomplete, failures: [...new Set(failures)], status: failures.length === 0 ? 'valid' : 'invalid' });
      }
      const selected = [...state.cases.values()].filter((item) => item.workflowId !== undefined);
      const nonselected = consumerRaw.filter((item) => !selected.some((c) => c.workflowId === item.workflowId && c.runId === item.runId));
      const extra = [...state.cases.keys()].filter((name) => !required.some((spec) => spec.name === name));
      state.receipt = {
        cases,
        lateAfterSeal: state.lateAfterSeal,
        nonselectedObservations: nonselected.length,
        unrecognizedCases: extra,
        diagnostics: diagnostics.map((item) => ({ ...item })),
        status: cases.every((item) => item.status === 'valid') && state.lateAfterSeal === 0 && extra.length === 0 ? 'valid' : 'invalid',
      };
      return state.receipt;
    },
    /** A post-seal observation is a custody/telemetry failure; refresh the receipt status after the fact. */
    status() {
      if (!state.receipt) return 'unsealed';
      return state.receipt.status === 'valid' && state.lateAfterSeal === 0 ? 'valid' : 'invalid';
    },
  };
  return session;
}

/**
 * Consumer-facing local receipt. Retains the complete sanitized expected span records, physical observation keys, the
 * exact execution identity and the nonselected diagnostic counts needed for a later backend query. Never raw payloads.
 */
export function summarizeTraceReceipt(sealed, trace) {
  return {
    status: sealed.status === 'valid' && trace.status() === 'valid' ? 'local-valid' : 'local-invalid',
    queried: false,
    lateAfterSeal: trace.lateAfterSeal(),
    nonselectedObservations: sealed.nonselectedObservations ?? 0,
    cases: sealed.cases.map((item) => ({
      name: item.name,
      status: item.status,
      traceId: item.traceId,
      run: item.run,
      execution: item.execution ? { ...item.execution } : undefined,
      expected: item.expected,
      selectedObservations: item.selectedObservations,
      observationKeys: [...item.observationKeys],
      spanIds: item.spans.map((entry) => entry.span.spanId),
      spans: item.spans.map((entry) => ({ key: entry.key, span: entry.span })),
      failures: item.failures,
      incomplete: item.incomplete,
    })),
  };
}

/** Flush one required trace in a single bounded request; never retries, never throws. */
export async function exportCase(fetchImpl, receipt, deps = {}) {
  const counts = { expected: receipt.expected, queued: receipt.spans.length, exported: 0, dropped: 0, failed: 0, incomplete: receipt.incomplete?.length ?? 0 };
  const result = { name: receipt.name, traceId: receipt.traceId, run: receipt.run, spanIds: receipt.spans.map((item) => item.span.spanId), counts, status: 'failed', reason: undefined, calls: 0 };
  if (receipt.status !== 'valid') {
    counts.dropped = counts.queued;
    result.reason = 'case-invalid';
    return result;
  }
  const spans = receipt.spans.map((item) => item.span);
  if (spans.length > LIMITS.spansPerTrace) {
    counts.dropped = spans.length;
    result.reason = 'overflow-spans';
    return result;
  }
  const body = JSON.stringify(buildOtlp(spans));
  if (Buffer.byteLength(body) > LIMITS.bytesPerTrace) {
    counts.dropped = spans.length;
    result.reason = 'overflow-bytes';
    return result;
  }
  if (typeof fetchImpl !== 'function') {
    counts.failed = spans.length;
    result.reason = 'no-fetch';
    return result;
  }
  result.calls = 1;
  try {
    const response = await fetchImpl(deps.endpoint ?? TRACE_ENDPOINT, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(deps.timeoutMs ?? LIMITS.exportMs),
    });
    if (!response?.ok) {
      counts.failed = spans.length;
      result.reason = 'http-status';
      return result;
    }
    let parsed;
    try {
      const text = await response.text();
      parsed = text === '' ? {} : JSON.parse(text);
    } catch {
      counts.failed = spans.length;
      result.reason = 'malformed-response';
      return result;
    }
    const rejected = Number(parsed?.partialSuccess?.rejectedSpans ?? 0);
    if (!parsed || typeof parsed !== 'object' || !Number.isFinite(rejected) || rejected < 0) {
      counts.failed = spans.length;
      result.reason = 'malformed-response';
      return result;
    }
    if (rejected > 0) {
      counts.failed = Math.min(rejected, spans.length);
      counts.exported = spans.length - counts.failed;
      result.reason = 'partial-success';
      return result;
    }
    counts.exported = spans.length;
    result.status = 'exported';
    return result;
  } catch (error) {
    counts.failed = spans.length;
    result.reason = error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'timeout' : 'export-error';
    return result;
  }
}

function normalizeId(value, bytes) {
  if (typeof value !== 'string') return null;
  if (value.length === bytes * 2 && /^[0-9a-f]+$/i.test(value)) return value.toLowerCase();
  if (/^[A-Za-z0-9+/]+={0,2}$/.test(value)) {
    const decoded = Buffer.from(value, 'base64');
    if (decoded.length === bytes) return decoded.toString('hex');
  }
  return null;
}

function attributeMap(attributes) {
  const map = new Map();
  for (const item of attributes ?? []) {
    const value = item?.value ?? {};
    if (map.has(item?.key)) map.duplicate = true;
    map.set(item?.key, value.stringValue ?? (value.intValue !== undefined ? String(value.intValue) : undefined));
  }
  return map;
}

/** Verify one backend trace body against the locally validated one-to-one mapping. */
export function verifyBackendTrace(body, expected) {
  const failures = [];
  const wanted = new Map(expected.spans.map((item) => [item.span.spanId, item.span]));
  if (wanted.size === 0 || wanted.size !== expected.spans.length) return ['empty-or-duplicate-expected'];
  const groups = body?.batches ?? body?.resourceSpans ?? [];
  if (!Array.isArray(groups) || groups.length === 0) return ['empty-backend'];
  const returned = [];
  for (const group of groups) {
    const resource = attributeMap(group?.resource?.attributes);
    if (resource.duplicate) failures.push('duplicate-resource-attribute');
    if (resource.size !== Object.keys(RESOURCE).length) failures.push('resource-mismatch');
    for (const [key, value] of Object.entries(RESOURCE)) if (resource.get(key) !== value) failures.push('resource-mismatch');
    for (const scope of group?.scopeSpans ?? []) {
      if (scope?.scope?.name !== SCOPE_NAME) failures.push('scope-mismatch');
      for (const span of scope?.spans ?? []) returned.push(span);
    }
  }
  const ids = [];
  for (const span of returned) {
    const spanId = normalizeId(span?.spanId, 8);
    const traceId = normalizeId(span?.traceId, 16);
    if (!spanId || traceId !== expected.traceId) {
      failures.push('identity-mismatch');
      continue;
    }
    ids.push(spanId);
    const want = wanted.get(spanId);
    if (!want) {
      failures.push('extra-span');
      continue;
    }
    if (span.name !== want.name) failures.push('name-mismatch');
    const got = attributeMap(span.attributes);
    if (got.duplicate) failures.push('duplicate-attribute-key');
    const exp = attributeMap(want.attributes);
    for (const key of got.keys()) if (!ATTRIBUTE_KEYS.includes(key)) failures.push('forbidden-attribute');
    for (const key of ATTRIBUTE_KEYS) if (got.get(key) !== exp.get(key)) failures.push(`attribute-mismatch:${key}`);
    if (got.size !== exp.size || (span.attributes ?? []).length !== (want.attributes ?? []).length) failures.push('attribute-count');
  }
  if (new Set(ids).size !== ids.length) failures.push('duplicate-returned-span');
  if (returned.length !== wanted.size) failures.push('span-count-mismatch');
  for (const id of wanted.keys()) if (!ids.includes(id)) failures.push('missing-span');
  return [...new Set(failures)];
}

const sleepMs = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Read-only bounded poll of one trace; 404/empty may wait, malformed/unexpected identity fails at once. */
export async function queryTrace(fetchImpl, expected, deps = {}) {
  const clock = deps.clock ?? Date.now;
  const sleep = deps.sleep ?? sleepMs;
  const deadline = deps.deadline ?? clock() + (deps.totalMs ?? LIMITS.queryTotalMs);
  const result = { name: expected.name, traceId: expected.traceId, status: 'failed', reason: undefined, calls: 0 };
  if (!HEX32.test(expected.traceId ?? '')) {
    result.reason = 'invalid-trace-id';
    return result;
  }
  while (clock() < deadline) {
    result.calls += 1;
    let response;
    try {
      response = await fetchImpl(`${deps.endpoint ?? QUERY_ENDPOINT}${expected.traceId}`, {
        method: 'GET',
        redirect: 'error',
        signal: AbortSignal.timeout(deps.requestMs ?? LIMITS.queryRequestMs),
      });
    } catch {
      response = null;
    }
    if (response?.ok) {
      let body;
      try {
        body = JSON.parse(await response.text());
      } catch {
        result.reason = 'malformed-response';
        return result;
      }
      const hasSpans = (body?.batches ?? body?.resourceSpans ?? []).length > 0;
      if (hasSpans) {
        const failures = verifyBackendTrace(body, expected);
        if (failures.length === 0) return { ...result, status: 'verified' };
        // Partial ingestion may still complete; wrong identity/attributes do not.
        if (failures.every((item) => item === 'missing-span' || item === 'span-count-mismatch')) {
          result.reason = 'incomplete-backend';
        } else {
          result.reason = failures[0];
          return result;
        }
      } else result.reason = 'empty';
    } else if (response && response.status !== 404) {
      result.reason = 'http-status';
    } else result.reason ??= 'not-found';
    await sleep(Math.min(deps.pollMs ?? LIMITS.queryPollMs, Math.max(0, deadline - clock())));
  }
  result.reason ??= 'deadline';
  return result;
}

/** All-case backend oracle: exactly the five required receipts, 28 spans, each trace verified by a real query. */
export async function queryRequiredTraces(fetchImpl, receipts, deps = {}) {
  const names = REQUIRED_CASES.map((item) => item.name);
  const failures = [];
  const have = receipts.map((item) => item?.name);
  if (receipts.length !== names.length || names.some((name) => have.filter((x) => x === name).length !== 1)) failures.push('required-case-set');
  const total = receipts.reduce((sum, item) => sum + (item?.spans?.length ?? 0), 0);
  if (total !== REQUIRED_SPAN_TOTAL) failures.push('required-span-total');
  if (receipts.some((item) => item?.status !== 'valid')) failures.push('local-invalid');
  for (const spec of REQUIRED_CASES) {
    const item = receipts.find((r) => r?.name === spec.name);
    if (!item) continue;
    if (!Array.isArray(item.spans) || item.spans.length === 0 || item.spans.length !== spec.count) failures.push(`case-cardinality:${spec.name}`);
    else if (new Set(item.spans.map((entry) => entry?.span?.spanId)).size !== item.spans.length || item.spans.some((entry) => entry?.span?.traceId !== item.traceId)) failures.push(`case-mapping:${spec.name}`);
    if (!HEX32.test(item.traceId ?? '') || !HEX16.test(item.run ?? '')) failures.push(`case-identity:${spec.name}`);
    if (typeof item.execution?.workflowId !== 'string' || item.execution.workflowId === '' || typeof item.execution?.runId !== 'string' || item.execution.runId === '') failures.push(`case-execution:${spec.name}`);
  }
  const distinct = (pick) => new Set(receipts.map(pick)).size !== receipts.length;
  if (distinct((item) => item?.traceId) || distinct((item) => item?.run) || distinct((item) => `${item?.execution?.workflowId}|${item?.execution?.runId}`)) failures.push('identity-not-distinct');
  if (failures.length > 0) return { status: 'failed', failures, results: [] };
  const deadline = (deps.clock ?? Date.now)() + (deps.totalMs ?? LIMITS.queryTotalMs);
  const results = await Promise.all(receipts.map((item) => queryTrace(fetchImpl, item, { ...deps, deadline })));
  return { status: results.every((item) => item.status === 'verified') ? 'verified' : 'failed', failures: [], results };
}
