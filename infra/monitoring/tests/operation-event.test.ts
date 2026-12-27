import assert from 'node:assert/strict';

import { beforeEach, test, vi } from 'vitest';

import { OperationEventWriter } from '../operation-event.ts';
import { recordingOptions } from './operation-writer.fixture.ts';

// The commands that run these tests are operations themselves.
beforeEach(() => {
  vi.stubEnv('OFFSCREEN_MONITOR_OPERATION_ID', undefined);
  vi.stubEnv('OFFSCREEN_MONITOR_CHANGE_ID', undefined);
  vi.stubEnv('OFFSCREEN_CHANGE_ID', undefined);
});

test('REC-8 REC-28 injected clock and identity emit schema v1 operation records', () => {
  const { options, records } = recordingOptions();
  const operation = new OperationEventWriter(options).begin('dev.startup');
  assert.ok(operation);
  const [record] = records();
  assert.ok(record);
  const { collectorSession, ...rest } = record;
  assert.match(String(collectorSession), /^[0-9a-f-]{36}$/);
  assert.deepEqual(rest, {
    schemaVersion: 1,
    kind: 'operation',
    source: 'operation-event.mjs',
    scopeId: 'install-test:boot-abc:host',
    observedAt: '2023-11-14T22:13:21.000Z',
    monotonicNs: '42000000005',
    sequence: 1,
    operation: {
      event: 'start',
      operationId: operation.operationId,
      name: 'dev.startup',
      changeId: 'inf46',
      git: { head: 'abc1234', branch: 'change/inf46-resource-correlation' },
      repoRef: { kind: 'basename', value: 'offscreen-rpg-inf46' },
      process: { pid: 4242, starttimeTicks: '999' },
      bootId: 'boot-abc',
    },
  });
});

test('REC-30 a phase is a span of its own inside the operation', () => {
  const { options, records } = recordingOptions();
  const operation = new OperationEventWriter(options).begin('dev.startup');
  const phaseId = operation?.startPhase('compile', 'outer-phase');
  operation?.endPhase('success');
  operation?.finish('success');
  const spans = records().map(({ operation: event }) => [
    event.event,
    event.phaseId,
    event.parentPhaseId,
    event.result,
  ]);
  assert.ok(phaseId);
  assert.deepEqual(spans, [
    ['start', undefined, undefined, undefined],
    ['phase-start', phaseId, 'outer-phase', undefined],
    ['phase-end', phaseId, 'outer-phase', 'success'],
    ['end', undefined, undefined, 'success'],
  ]);
});

test('REC-29 an operation ends once', () => {
  const { options, records } = recordingOptions();
  const operation = new OperationEventWriter(options).begin('safe.op');
  operation?.rollback('rollback');
  operation?.finish('success');
  operation?.startPhase('late');
  assert.deepEqual(
    records().map((record) => record.operation.event),
    ['start', 'rollback'],
  );
});

test.each([
  'Bearer super-secret-token-value',
  'aws_secret_access_key',
  'password=abc',
])('REC-32 secret input is rejected and not written: %s', (secret) => {
  const { options, records } = recordingOptions();
  const refusing = new OperationEventWriter(options);
  assert.equal(refusing.begin(secret), undefined);
  assert.equal(refusing.diagnostic, 'secret_like_name');
  assert.deepEqual(records(), []);

  const writer = new OperationEventWriter(options);
  assert.equal(writer.begin('safe.op')?.startPhase(secret), undefined);
  assert.equal(writer.diagnostic, 'secret_like_phaseName');
  assert.equal(records().length, 1);
});

test('REC-32 a name that is no short label is not written', () => {
  const { options, records } = recordingOptions();
  const writer = new OperationEventWriter(options);
  assert.equal(writer.begin('rm -rf /home/operator'), undefined);
  assert.equal(writer.diagnostic, 'invalid_operation_name');
  assert.deepEqual(records(), []);
});

test('REC-31 write failure does not fail the caller', () => {
  const writer = new OperationEventWriter({
    ...recordingOptions().options,
    append: () => {
      throw new Error('EACCES');
    },
  });
  writer.begin('safe.op')?.finish('success');
  assert.equal(writer.diagnostic, 'monitor_write_failed');
});

test.each([{ disabled: true }, { stateExists: () => false }])(
  'REC-31 nothing is written without a monitor: %o',
  (absent) => {
    const { options, records } = recordingOptions();
    const writer = new OperationEventWriter({ ...options, ...absent });
    writer.begin('safe.op')?.finish('success');
    assert.equal(writer.diagnostic, 'monitor_state_unavailable');
    assert.deepEqual(records(), []);
  },
);
