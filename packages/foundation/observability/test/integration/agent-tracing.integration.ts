import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { onTestFinished, test } from 'vitest';
import { KEY, start } from '../agent-tracing-support.js';
import { step } from '../fixtures/agent-tracing.js';
import { httpReceiver } from '../otlp-receivers.js';
import { passTheBound } from '../shutdown-bound.js';

// OTLP protobuf: Span.status (field 15, length 2) holding only Status.code (field 3) = ERROR (2).
const ERROR_STATUS_WITHOUT_MESSAGE = '\x7a\x02\x18\x02';

test('OBS-25 a declared record is exported with the key, resource, kind, attributes and an error status without message', async () => {
  const receiver = await httpReceiver();
  const { tracing, diagnostics } = start(receiver.endpoint);
  assert.ok(tracing);
  const attemptId = randomUUID();
  tracing.record(step({ 'session.id': attemptId }, { failed: true }));
  await tracing.shutdown();
  await receiver.close();

  assert.equal(receiver.requests.length, 1);
  assert.equal(receiver.requests[0]?.headers.authorization, `Bearer ${KEY}`);
  const body = receiver.bodies();
  for (const expected of [
    'probe-worker',
    'openinference.project.name',
    'probe-project',
    'demo.step',
    'openinference.span.kind',
    'LLM',
    attemptId,
    'demo.outcome',
    '0.0125',
    ERROR_STATUS_WITHOUT_MESSAGE,
  ]) {
    assert.ok(body.includes(expected), `missing ${JSON.stringify(expected)}`);
  }
  assert.deepEqual(diagnostics, []);
});

test('OBS-28 OBS-29 shutdown resolves at its bound though the collector takes the export and never answers, and reports it', async () => {
  let taken: () => void = () => undefined;
  const has = new Promise<void>((resolve) => {
    taken = resolve;
  });
  const receiver = await httpReceiver(() => {
    taken();
  });
  onTestFinished(() => receiver.close());
  const { tracing, diagnostics } = start(receiver.endpoint);
  assert.ok(tracing);
  tracing.record(step());
  await passTheBound(() => tracing.shutdown(), has);
  assert.deepEqual(diagnostics, ['agent_tracing_shutdown_failed']);
});
