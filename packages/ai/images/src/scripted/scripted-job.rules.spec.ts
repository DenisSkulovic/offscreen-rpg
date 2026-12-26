import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  readScriptedId,
  scriptedCancel,
  scriptedDispose,
  scriptedResult,
  scriptedStatus,
  scriptedSubmission,
} from './scripted-job.rules.js';

const script = {
  submit: 'accept',
  delayMs: 1000,
  result: 'success',
  image: 'valid',
  costUsd: '0.003',
} as const;
const ID = 'scripted-5000-256x512-764cabcf-b745-4b3e-ae38-1200304cf45b';
const job = { submittedAt: 5000, width: 256, height: 512 };

test('PIX-54 the submission time and size are read from the request id, and no other id is scripted', () => {
  assert.deepEqual(readScriptedId(ID), job);
  for (const id of [
    '764cabcf-b745-4b3e-ae38-1200304cf45b',
    `x${ID}`,
    `${ID}0`,
    'scripted-5000-256x512-short',
  ]) {
    assert.equal(readScriptedId(id), undefined, id);
  }
});

test('PIX-55 the submission is accepted, or its response lost with or without a request id', () => {
  assert.deepEqual(scriptedSubmission(script, ID), {
    kind: 'accepted',
    requestId: ID,
  });
  assert.deepEqual(scriptedSubmission({ ...script, submit: 'lost' }, ID), {
    kind: 'unknown',
    reason: 'transport',
  });
  assert.deepEqual(
    scriptedSubmission({ ...script, submit: 'lost_with_id' }, ID),
    { kind: 'unknown', reason: 'http_status', requestId: ID },
  );
});

test('PIX-53 a job is queued for the first half of its delay, running for the second, then completed', () => {
  for (const [elapsed, kind] of [
    [0, 'queued'],
    [499, 'queued'],
    [500, 'running'],
    [999, 'running'],
    [1000, 'completed'],
  ] as const) {
    assert.deepEqual(
      scriptedStatus(script, job, ID, 5000 + elapsed),
      { kind },
      String(elapsed),
    );
  }
  assert.deepEqual(scriptedStatus(script, undefined, ID, 9000), {
    kind: 'not_found',
  });
});

test('PIX-49 PIX-55 a scripted failure is failed with exact evidence at zero', () => {
  assert.deepEqual(
    scriptedStatus({ ...script, result: 'failure' }, job, ID, 6000),
    {
      kind: 'failed',
      errorType: 'scripted_failure',
      charge: { state: 'exact', costUsd: '0', effectId: ID },
    },
  );
});

test('PIX-49 PIX-55 a result succeeds from the delay on, flagged or not, at the scripted cost', () => {
  for (const [result, flagged] of [
    ['success', false],
    ['flagged', true],
  ] as const) {
    assert.deepEqual(scriptedResult({ ...script, result }, job, ID, 6000), {
      kind: 'succeeded',
      image: {
        url: `scripted://image/${ID}`,
        contentType: 'image/png',
        width: 256,
        height: 512,
      },
      flagged,
      charge: { state: 'exact', costUsd: '0.003', effectId: ID },
    });
  }
});

test('PIX-43 PIX-45 PIX-55 a result read too early or of a failed job is unavailable; an expired or unknown one is expired', () => {
  const down = { kind: 'unavailable', reason: 'http_status' };
  assert.deepEqual(scriptedResult(script, job, ID, 5999), down);
  assert.deepEqual(
    scriptedResult({ ...script, result: 'failure' }, job, ID, 6000),
    down,
  );
  assert.deepEqual(
    scriptedResult({ ...script, result: 'expired' }, job, ID, 6000),
    { kind: 'expired' },
  );
  assert.deepEqual(scriptedResult(script, undefined, ID, 6000), {
    kind: 'expired',
  });
});

test('PIX-55 cancel and dispose answer cancelled and disposed by default, or as scripted', () => {
  assert.deepEqual(scriptedCancel(script), { kind: 'cancelled' });
  assert.deepEqual(scriptedDispose(script), { kind: 'disposed' });
  for (const kind of ['cancel_requested', 'finished', 'not_found'] as const) {
    assert.deepEqual(scriptedCancel({ ...script, cancel: kind }), { kind });
  }
  for (const kind of ['not_finished', 'not_found'] as const) {
    assert.deepEqual(scriptedDispose({ ...script, dispose: kind }), { kind });
  }
  const down = { kind: 'unavailable', reason: 'http_status' };
  assert.deepEqual(scriptedCancel({ ...script, cancel: 'unavailable' }), down);
  assert.deepEqual(
    scriptedDispose({ ...script, dispose: 'unavailable' }),
    down,
  );
});
