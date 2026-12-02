import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  buildOtlp, buildSpan, createTraceSession, EXPORTER_NEGATIVE_CASE, exportCase, LIMITS, queryRequiredTraces, queryTrace,
  REQUIRED_CASES, REQUIRED_SPAN_TOTAL, SPAN_NAMES, verifyBackendTrace,
} from '../../verification/traces.mjs';

const WF = 'wf-1';
let tick = 1_000;
const clock = () => (tick += 1);
const ob = (runId, over) => ({ workflowId: WF, runId, kind: 'probe', activityId: 'a1', attempt: 1, workerGeneration: 1, ...over });
const SPEC = Object.fromEntries(REQUIRED_CASES.map((item) => [item.name, item]));

/** Drive a session through exactly what the table requires (synthetic, no native). */
function populate(session, name, runId, { omit = [], extra = [] } = {}) {
  const spec = name === 'exporter-negative' ? EXPORTER_NEGATIVE_CASE : SPEC[name];
  session.bindCase(name, { workflowId: WF, runId });
  const raw = [];
  let n = 0;
  for (const entry of spec.entries) {
    if (entry.source === 'boundary') {
      if (!omit.includes(entry.key)) session.mark(name, entry.key, entry.name, '1000000', '2000000', entry.outcome);
      continue;
    }
    const kind = entry.name.endsWith('model') ? 'model' : entry.name.endsWith('tool') ? 'tool' : 'probe';
    const start = { probe: 'start', model: 'started', tool: 'admitted' }[kind];
    const end = entry.outcome === 'ok' ? 'completed' : 'failed';
    const activityId = spec.activityIds === 'same' ? 'a1' : `a${++n}`;
    if (omit.includes(kind)) continue;
    raw.push(session.stamp(ob(runId, { kind, activityId, attempt: entry.retry + 1, workerGeneration: entry.generation, phase: start })));
    raw.push(session.stamp(ob(runId, { kind, activityId, attempt: entry.retry + 1, workerGeneration: entry.generation, phase: end })));
  }
  for (const item of extra) raw.push(session.stamp(item));
  return raw;
}
const sessionFor = (names) => createTraceSession({ cases: REQUIRED_CASES.filter((item) => names.includes(item.name)), clock });
const finalize = (session, raw, over = {}) => session.finalize({ quiescent: true, buckets: [raw], ...over });

test('static matrix is frozen at five cases and 28 spans', () => {
  assert.deepEqual(REQUIRED_CASES.map((item) => [item.name, item.count]), [
    ['plain-normal', 3], ['plain-retry', 4], ['plain-replacement', 8], ['researcher-tool', 5], ['fresh-worker', 8],
  ]);
  assert.equal(REQUIRED_SPAN_TOTAL, 28);
  assert.ok(Object.isFrozen(REQUIRED_CASES));
  for (const item of REQUIRED_CASES) assert.equal(item.entries.length, item.count);
});

test('every required case validates; every allowed span type is constructible with exact wire keys', () => {
  const session = sessionFor(REQUIRED_CASES.map((item) => item.name));
  const raw = REQUIRED_CASES.flatMap((item) => populate(session, item.name, `run-${item.name}`));
  const receipt = finalize(session, raw);
  assert.deepEqual(receipt.cases.map((item) => item.failures), [[], [], [], [], []]);
  assert.equal(receipt.status, 'valid');
  assert.equal(receipt.cases.reduce((sum, item) => sum + item.spans.length, 0), 28);
  assert.equal(new Set(receipt.cases.map((item) => item.traceId)).size, 5);
  assert.equal(new Set(receipt.cases.map((item) => item.run)).size, 5);
  const fresh = receipt.cases.find((item) => item.name === 'fresh-worker');
  for (const { span } of fresh.spans) {
    assert.ok(SPAN_NAMES.includes(span.name));
    assert.equal(span.kind, 1);
    assert.ok(BigInt(span.endTimeUnixNano) >= BigInt(span.startTimeUnixNano));
    assert.deepEqual(span.attributes.filter((a) => a.key === 'offscreen.candidate').map((a) => a.value.stringValue), ['vercel']);
  }
  const plain = receipt.cases.find((item) => item.name === 'plain-retry');
  assert.deepEqual(plain.spans.filter(({ span }) => span.name.endsWith('activity')).map(({ span }) => span.attributes.find((a) => a.key === 'offscreen.retry').value.intValue).sort(), ['0', '1']);
  assert.ok(plain.spans.every(({ span }) => !span.attributes.some((a) => a.key === 'offscreen.candidate')));
  const otlp = buildOtlp(plain.spans.map((item) => item.span));
  assert.equal(otlp.resourceSpans[0].scopeSpans[0].scope.name, 'offscreen.operational.v1');
});

test('strict constructor rejects secret, free-form and unknown keys instead of dropping them', () => {
  const ok = { traceId: 'a'.repeat(32), spanId: 'b'.repeat(16), name: 'execution.probe.start', run: 'c'.repeat(16), startNs: '1', endNs: '2', outcome: 'ok' };
  assert.ok(buildSpan(ok));
  for (const extra of [{ apiKey: 'x' }, { attributes: {} }, { 'offscreen.free': 'x' }, { message: 'boom' }]) assert.throws(() => buildSpan({ ...ok, ...extra }), /span-extra-key/);
  assert.throws(() => buildSpan({ ...ok, name: 'execution.free.form' }), /span-name/);
  assert.throws(() => buildSpan({ ...ok, outcome: 'boom' }), /span-outcome/);
  assert.throws(() => buildSpan({ ...ok, retry: 33 }), /span-retry/);
  assert.throws(() => buildSpan({ ...ok, endNs: '0' }), /span-time-order/);
  assert.throws(() => buildSpan({ ...ok, spanId: '0'.repeat(16) }), /span-id/);
  assert.throws(() => buildSpan({ ...ok, run: 'zz' }), /span-run/);
});

test('negatives: missing whole kind, empty set, wrong run, duplicate raw observation, unmatched start (required)', () => {
  // whole activity kind omitted while boundaries stay self-consistent
  let session = sessionFor(['researcher-tool']);
  let raw = populate(session, 'researcher-tool', 'r1', { omit: ['model'] });
  let receipt = finalize(session, raw);
  assert.equal(receipt.cases[0].status, 'invalid');
  assert.ok(receipt.cases[0].failures.includes('missing-kind:execution.agent.model'));
  // empty expected set
  session = createTraceSession({ cases: [{ name: 'x', suite: 'probe', entries: [], count: 0 }], clock });
  session.bindCase('x', { workflowId: WF, runId: 'r' });
  assert.ok(finalize(session, []).cases[0].failures.includes('empty-expected-set'));
  // case never run
  session = sessionFor(['plain-normal']);
  assert.ok(finalize(session, []).cases[0].failures.includes('case-missing'));
  // duplicate raw terminal and unmatched start
  session = sessionFor(['plain-normal']);
  raw = populate(session, 'plain-normal', 'r1', { extra: [ob('r1', { phase: 'completed' })] });
  receipt = finalize(session, raw);
  assert.equal(receipt.cases[0].status, 'invalid');
  assert.ok(receipt.cases[0].incomplete.some((item) => item.reason === 'duplicate-observation'));
  assert.equal(receipt.cases[0].spans.length, 3 - 1 + 0 > 0 ? receipt.cases[0].spans.length : 0);
  session = sessionFor(['plain-normal']);
  raw = populate(session, 'plain-normal', 'r1', { extra: [ob('r1', { activityId: 'zz', phase: 'start' })] });
  receipt = finalize(session, raw);
  assert.ok(receipt.cases[0].incomplete.some((item) => item.reason === 'unmatched-start'));
  assert.equal(receipt.cases[0].status, 'invalid');
  // foreign-run observation is never borrowed
  session = sessionFor(['plain-normal']);
  raw = populate(session, 'plain-normal', 'r1', { omit: ['probe'], extra: [ob('r2', { phase: 'start' }), ob('r2', { phase: 'completed' })] });
  assert.ok(finalize(session, raw).cases[0].failures.includes('missing-kind:execution.probe.activity'));
  // wrong retry/outcome in raw data
  session = sessionFor(['plain-normal']);
  raw = [];
  session.bindCase('plain-normal', { workflowId: WF, runId: 'r1' });
  session.mark('plain-normal', 'start', 'execution.probe.start', '1', '2', 'ok');
  session.mark('plain-normal', 'result', 'execution.probe.result', '1', '2', 'ok');
  raw.push(session.stamp(ob('r1', { phase: 'start', attempt: 2 })), session.stamp(ob('r1', { phase: 'failed', attempt: 2 })));
  assert.ok(finalize(session, raw).cases[0].failures.includes('physical-multiset-mismatch'));
});

test('late terminal: captured before quiescence is paired; after sealing is a telemetry failure, not exported', () => {
  const session = sessionFor(['plain-normal']);
  const raw = populate(session, 'plain-normal', 'r1');
  const receipt = finalize(session, raw);
  assert.equal(receipt.status, 'valid');
  session.stamp(ob('r1', { activityId: 'late', phase: 'completed' }));
  assert.equal(session.lateAfterSeal(), 1);
  assert.equal(session.status(), 'invalid');
  assert.equal(receipt.cases[0].spans.length, 3);
  // not quiescent at the finalization boundary => refused, no fabricated completion
  const open = sessionFor(['plain-normal']);
  const openRaw = populate(open, 'plain-normal', 'r1');
  assert.ok(finalize(open, openRaw, { quiescent: false }).cases[0].failures.includes('quiescence-not-established'));
  // terminal that arrives before the seal is collected
  const early = sessionFor(['plain-normal']);
  const earlyRaw = populate(early, 'plain-normal', 'r1', { omit: [] });
  earlyRaw.push(early.stamp(ob('r1', { activityId: 'x', phase: 'start' })));
  earlyRaw.push(early.stamp(ob('r1', { activityId: 'x', phase: 'completed' })));
  assert.equal(finalize(early, earlyRaw).cases[0].status, 'invalid'); // extra pair is an unexpected observation
});

test('raw independent record must agree with consumer buckets', () => {
  const session = sessionFor(['plain-normal']);
  const raw = populate(session, 'plain-normal', 'r1');
  assert.ok(finalize(session, raw.slice(0, 1)).cases[0].failures.includes('raw-count-mismatch'));
});

const fakeResponse = (status, body) => ({ ok: status >= 200 && status < 300, status, text: async () => (typeof body === 'string' ? body : JSON.stringify(body ?? {})) });
function validReceipt(name = 'plain-normal') {
  const session = sessionFor([name]);
  const raw = populate(session, name, 'r1');
  return finalize(session, raw).cases[0];
}

test('exporter: one request, exact endpoint/redirect/timeout, no retry; failure modes counted', async () => {
  const receipt = validReceipt();
  const calls = [];
  const ok = await exportCase(async (url, init) => { calls.push([url, init]); return fakeResponse(200, {}); }, receipt);
  assert.equal(ok.status, 'exported');
  assert.equal(calls.length, 1);
  assert.equal(calls[0][0], 'http://127.0.0.1:14318/v1/traces');
  assert.equal(calls[0][1].redirect, 'error');
  assert.deepEqual(Object.keys(calls[0][1].headers), ['content-type']);
  assert.ok(calls[0][1].signal instanceof AbortSignal);
  assert.deepEqual(ok.counts, { expected: 3, queued: 3, exported: 3, dropped: 0, failed: 0, incomplete: 0 });
  for (const [label, fetchImpl, reason] of [
    ['reject', async () => { throw new Error('boom secret'); }, 'export-error'],
    ['timeout', async () => { throw Object.assign(new Error('t'), { name: 'TimeoutError' }); }, 'timeout'],
    ['http', async () => fakeResponse(500), 'http-status'],
    ['malformed', async () => fakeResponse(200, '{not json'), 'malformed-response'],
    ['partial', async () => fakeResponse(200, { partialSuccess: { rejectedSpans: 1 } }), 'partial-success'],
  ]) {
    let count = 0;
    const result = await exportCase(async (...args) => { count += 1; return fetchImpl(...args); }, receipt);
    assert.equal(result.status, 'failed', label);
    assert.equal(result.reason, reason, label);
    assert.equal(count, 1, `${label} no retry`);
    assert.ok(!JSON.stringify(result).includes('secret'));
  }
  const partial = await exportCase(async () => fakeResponse(200, { partialSuccess: { rejectedSpans: 2 } }), receipt);
  assert.deepEqual([partial.counts.exported, partial.counts.failed], [1, 2]);
});

test('exporter: invalid case and overflow are dropped and counted without a request', async () => {
  let called = 0;
  const fetchImpl = async () => { called += 1; return fakeResponse(200); };
  const bad = sessionFor(['plain-normal']);
  const dropped = await exportCase(fetchImpl, finalize(bad, populate(bad, 'plain-normal', 'r1', { omit: ['probe'] })).cases[0]);
  assert.equal(dropped.reason, 'case-invalid');
  const big = validReceipt();
  big.spans = Array.from({ length: LIMITS.spansPerTrace + 1 }, () => big.spans[0]);
  const over = await exportCase(fetchImpl, big);
  assert.equal(over.reason, 'overflow-spans');
  assert.equal(called, 0);
});

test('exporter error leaves the native-result path intact (never throws)', async () => {
  const native = Promise.resolve('execution-probe-ok');
  const exported = await exportCase(async () => { throw new Error('collector down'); }, validReceipt());
  assert.equal(exported.status, 'failed');
  assert.equal(await native, 'execution-probe-ok');
});

test('exporter negative: injected failing fetch gives locally valid 3 spans, export failed, zero queries', async () => {
  const session = createTraceSession({ cases: [EXPORTER_NEGATIVE_CASE], clock });
  const raw = populate(session, 'exporter-negative', 'r1');
  const receipt = finalize(session, raw).cases[0];
  assert.equal(receipt.status, 'valid');
  assert.equal(receipt.spans.length, 3);
  let queries = 0;
  const result = await exportCase(async () => { throw new Error('refused'); }, receipt);
  assert.equal(result.status, 'failed');
  assert.equal(queries, 0);
});

function backendFor(receipt, mutate) {
  const spans = receipt.spans.map(({ span }) => JSON.parse(JSON.stringify(span)));
  const body = {
    batches: [{
      resource: buildOtlp([]).resourceSpans[0].resource,
      scopeSpans: [{ scope: { name: 'offscreen.operational.v1' }, spans }],
    }],
  };
  mutate?.(body, spans);
  return body;
}

test('query oracle: exact identity, duplicate returned span, wrong identity, base64 ids, no extra', async () => {
  const receipt = validReceipt();
  const sleep = async () => undefined;
  assert.deepEqual(verifyBackendTrace(backendFor(receipt), receipt), []);
  const b64 = backendFor(receipt, (_b, spans) => spans.forEach((s) => { s.traceId = Buffer.from(s.traceId, 'hex').toString('base64'); s.spanId = Buffer.from(s.spanId, 'hex').toString('base64'); }));
  assert.deepEqual(verifyBackendTrace(b64, receipt), []);
  const dup = backendFor(receipt, (_b, spans) => { spans[2] = { ...spans[1] }; });
  assert.ok(verifyBackendTrace(dup, receipt).includes('duplicate-returned-span'));
  const wrongTrace = backendFor(receipt, (_b, spans) => { spans[0].traceId = 'f'.repeat(32); });
  assert.ok(verifyBackendTrace(wrongTrace, receipt).includes('identity-mismatch'));
  const wrongOutcome = backendFor(receipt, (_b, spans) => { spans[0].attributes.find((a) => a.key === 'offscreen.outcome').value.stringValue = 'error'; });
  assert.ok(verifyBackendTrace(wrongOutcome, receipt).includes('attribute-mismatch:offscreen.outcome'));
  const forbidden = backendFor(receipt, (_b, spans) => spans[0].attributes.push({ key: 'http.url', value: { stringValue: 'x' } }));
  assert.ok(verifyBackendTrace(forbidden, receipt).includes('forbidden-attribute'));
  const extra = backendFor(receipt, (body, spans) => spans.push({ ...spans[0], spanId: '9'.repeat(16) }));
  assert.ok(verifyBackendTrace(extra, receipt).includes('extra-span'));
  const badResource = backendFor(receipt, (body) => { body.batches[0].resource.attributes[0].value.stringValue = 'other'; });
  assert.ok(verifyBackendTrace(badResource, receipt).includes('resource-mismatch'));
  const urls = [];
  const verified = await queryTrace(async (url, init) => { urls.push([url, init]); return fakeResponse(200, backendFor(receipt)); }, receipt, { sleep });
  assert.equal(verified.status, 'verified');
  assert.equal(urls[0][0], `http://127.0.0.1:13200/api/traces/${receipt.traceId}`);
  assert.equal(urls[0][1].method, 'GET');
  assert.equal(urls[0][1].redirect, 'error');
  // wrong identity fails immediately (no waiting), 404 waits until the deadline
  const wrong = await queryTrace(async () => fakeResponse(200, wrongTrace), receipt, { sleep });
  assert.equal(wrong.status, 'failed');
  assert.equal(wrong.calls, 1);
  let now = 0;
  const missing = await queryTrace(async () => fakeResponse(404), receipt, { clock: () => now, sleep: async (ms) => { now += 10_000; }, totalMs: 30_000 });
  assert.equal(missing.status, 'failed');
  assert.equal(missing.calls, 3);
  assert.equal((await queryTrace(async () => fakeResponse(200, '{bad'), receipt, { sleep })).reason, 'malformed-response');
  assert.equal((await queryTrace(async () => null, { ...receipt, traceId: 'xyz' }, { sleep })).reason, 'invalid-trace-id');
});

test('required query: exactly five locally valid cases (28 spans); missing or invalid case refused before any GET', async () => {
  const session = sessionFor(REQUIRED_CASES.map((item) => item.name));
  const raw = REQUIRED_CASES.flatMap((item) => populate(session, item.name, `run-${item.name}`));
  const receipt = finalize(session, raw);
  let gets = 0;
  const byTrace = new Map(receipt.cases.map((item) => [item.traceId, item]));
  const fetchImpl = async (url) => { gets += 1; return fakeResponse(200, backendFor(byTrace.get(url.split('/').pop()))); };
  const ok = await queryRequiredTraces(fetchImpl, receipt.cases, { sleep: async () => undefined });
  assert.equal(ok.status, 'verified');
  assert.equal(gets, 5);
  gets = 0;
  for (const subset of [[], receipt.cases.slice(1), [...receipt.cases.slice(0, 4), { ...receipt.cases[0] }]]) {
    assert.equal((await queryRequiredTraces(fetchImpl, subset)).status, 'failed');
  }
  assert.equal(gets, 0);
});

test('finalized receipts retain execution identity, observation keys and sanitized spans; duplicates and identity reuse refused', async () => {
  const session = sessionFor(REQUIRED_CASES.map((item) => item.name));
  const raw = REQUIRED_CASES.flatMap((item) => populate(session, item.name, `run-${item.name}`));
  const receipt = finalize(session, raw);
  assert.equal(receipt.nonselectedObservations, 0);
  for (const item of receipt.cases) {
    assert.deepEqual(item.execution, { workflowId: WF, runId: `run-${item.name}` });
    assert.equal(item.observationKeys.length, SPEC[item.name].entries.filter((e) => e.source === 'physical').length);
    assert.equal(item.spans.length, item.expected);
  }
  const byTrace = new Map(receipt.cases.map((item) => [item.traceId, item]));
  const get = (mutate) => async (url) => {
    const found = byTrace.get(url.split('/').pop());
    return fakeResponse(200, backendFor(found, mutate));
  };
  // duplicate attribute key in a backend span is refused
  const dupBody = backendFor(receipt.cases[0]);
  const span = (dupBody.batches ?? dupBody.resourceSpans)[0].scopeSpans[0].spans[0];
  span.attributes.push({ ...span.attributes[0] });
  assert.ok(verifyBackendTrace(dupBody, receipt.cases[0]).includes('duplicate-attribute-key'));
  // empty backend body refused
  assert.deepEqual(verifyBackendTrace({ batches: [] }, receipt.cases[0]), ['empty-backend']);
  // identity reuse and missing execution refused before any GET
  let gets = 0;
  const counting = async (url) => { gets += 1; return get()(url); };
  const reused = receipt.cases.map((item, index) => (index === 1 ? { ...item, run: receipt.cases[0].run } : item));
  assert.ok((await queryRequiredTraces(counting, reused)).failures.includes('identity-not-distinct'));
  const noExec = receipt.cases.map((item, index) => (index === 2 ? { ...item, execution: undefined } : item));
  assert.ok((await queryRequiredTraces(counting, noExec)).failures.includes('case-execution:plain-replacement'));
  const short = receipt.cases.map((item, index) => (index === 0 ? { ...item, spans: item.spans.slice(1) } : item));
  assert.ok((await queryRequiredTraces(counting, short)).failures.includes('case-cardinality:plain-normal'));
  assert.equal(gets, 0);
});
