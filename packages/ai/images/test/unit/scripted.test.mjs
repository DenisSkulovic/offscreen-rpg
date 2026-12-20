import assert from 'node:assert/strict';
import test from 'node:test';
import { createImageGenerator } from '../../dist/index.js';

// Specification tests of the scripted generator (PIX-15, PIX-6 and PIX-11 for its lifecycle).

const base = {
  submit: 'accept',
  delayMs: 1000,
  result: 'success',
  image: 'valid',
  costUsd: '0.003',
};

function scripted(script = {}, clock = { now: 1_000_000 }) {
  const g = createImageGenerator({
    kind: 'scripted',
    model: 'fal-ai/flux/schnell',
    unitPriceMicrousd: 3000,
    script: { ...base, ...script },
    clock: () => clock.now,
  });
  return { g, clock, job: g.prepare({ prompt: 'p', width: 256, height: 512 }) };
}

const permit = () => true;

test('PIX-15 a scripted job is queued, running, then completed after its delay, and succeeds', async () => {
  const { g, clock, job } = scripted();
  const submitted = await g.submit(job, { permit });
  assert.equal(submitted.kind, 'accepted');
  const id = submitted.requestId;
  assert.match(id, /^[A-Za-z0-9-]{1,128}$/);
  assert.deepEqual(await g.status(id), { kind: 'queued' });
  clock.now += 600;
  assert.deepEqual(await g.status(id), { kind: 'running' });
  clock.now += 400;
  assert.deepEqual(await g.status(id), { kind: 'completed' });
  const result = await g.result(id);
  assert.equal(result.kind, 'succeeded');
  assert.equal(result.flagged, false);
  assert.deepEqual(result.charge, {
    state: 'exact',
    costUsd: '0.003',
    effectId: id,
  });
  const acquired = await g.acquire(result.image, { width: 256, height: 512 });
  assert.equal(acquired.kind, 'acquired');
  assert.equal(acquired.contentType, 'image/png');
  assert.equal(acquired.width, 256);
  assert.equal(acquired.height, 512);
});

test('PIX-15 another generator with the same script answers a job the same, from its request id', async () => {
  const first = scripted();
  const { requestId } = await first.g.submit(first.job, { permit });
  const second = scripted({}, { now: first.clock.now + 5000 });
  assert.deepEqual(await second.g.status(requestId), { kind: 'completed' });
  assert.equal((await second.g.result(requestId)).kind, 'succeeded');
});

test('PIX-15 a result read before completion is unavailable', async () => {
  const { g, job } = scripted();
  const { requestId } = await g.submit(job, { permit });
  assert.equal((await g.result(requestId)).kind, 'unavailable');
});

test('PIX-15 a lost submission response is unknown, with or without a request id', async () => {
  const lost = scripted({ submit: 'lost' });
  assert.deepEqual(await lost.g.submit(lost.job, { permit }), {
    kind: 'unknown',
    reason: 'transport',
  });
  const lostWithId = scripted({ submit: 'lost_with_id' });
  const outcome = await lostWithId.g.submit(lostWithId.job, { permit });
  assert.equal(outcome.kind, 'unknown');
  assert.equal(outcome.reason, 'http_status');
  assert.equal((await lostWithId.g.status(outcome.requestId)).kind, 'queued');
});

test('PIX-6 a scripted submission asks the permit for the exact bytes', async () => {
  const { g, job } = scripted();
  const seen = [];
  assert.deepEqual(
    await g.submit(job, { permit: (b) => (seen.push(b), false) }),
    { kind: 'not_sent', reason: 'permit_refused' },
  );
  assert.deepEqual(seen, [job.body]);
});

test('PIX-15 a scripted failure is failed with exact evidence', async () => {
  const { g, clock, job } = scripted({ result: 'failure' });
  const { requestId } = await g.submit(job, { permit });
  clock.now += 1000;
  assert.deepEqual(await g.status(requestId), {
    kind: 'failed',
    errorType: 'scripted_failure',
    charge: { state: 'exact', costUsd: '0', effectId: requestId },
  });
});

test('PIX-15 a flagged scripted result succeeds with the flag and the exact charge', async () => {
  const { g, clock, job } = scripted({ result: 'flagged' });
  const { requestId } = await g.submit(job, { permit });
  clock.now += 1000;
  const result = await g.result(requestId);
  assert.equal(result.kind, 'succeeded');
  assert.equal(result.flagged, true);
  assert.equal(result.charge.costUsd, '0.003');
});

test('PIX-15 an expired scripted result is expired', async () => {
  const { g, clock, job } = scripted({ result: 'expired' });
  const { requestId } = await g.submit(job, { permit });
  clock.now += 1000;
  assert.deepEqual(await g.result(requestId), { kind: 'expired' });
});

test('PIX-15 an invalid scripted image goes through the same validation', async () => {
  const { g, clock, job } = scripted({ image: 'invalid' });
  const { requestId } = await g.submit(job, { permit });
  clock.now += 1000;
  const result = await g.result(requestId);
  assert.deepEqual(await g.acquire(result.image, { width: 256, height: 512 }), {
    kind: 'invalid',
    reason: 'signature',
  });
});

test('PIX-15 a scripted generator refuses a live URL and a mismatched size', async () => {
  const { g, clock, job } = scripted();
  const { requestId } = await g.submit(job, { permit });
  clock.now += 1000;
  const result = await g.result(requestId);
  assert.deepEqual(
    await g.acquire(
      { url: 'https://v3.fal.media/files/a.png' },
      { width: 256, height: 512 },
    ),
    { kind: 'refused' },
  );
  assert.deepEqual(await g.acquire(result.image, { width: 512, height: 512 }), {
    kind: 'invalid',
    reason: 'dimensions',
  });
});

test('PIX-15 an unknown request id is not_found', async () => {
  const { g } = scripted();
  assert.deepEqual(await g.status('764cabcf-b745-4b3e-ae38-1200304cf45b'), {
    kind: 'not_found',
  });
});

test('PIX-15 PIX-25 PIX-26 a scripted cancel and dispose answer cancelled and disposed by default, or as scripted', async () => {
  const id = '764cabcf-b745-4b3e-ae38-1200304cf45b';
  const { g } = scripted();
  assert.deepEqual(await g.cancel(id), { kind: 'cancelled' });
  assert.deepEqual(await g.dispose(id), { kind: 'disposed' });
  for (const kind of ['cancel_requested', 'finished', 'not_found']) {
    const { g: other } = scripted({ cancel: kind });
    assert.deepEqual(await other.cancel(id), { kind });
  }
  for (const kind of ['not_finished', 'not_found']) {
    const { g: other } = scripted({ dispose: kind });
    assert.deepEqual(await other.dispose(id), { kind });
  }
  const { g: down } = scripted({
    cancel: 'unavailable',
    dispose: 'unavailable',
  });
  assert.deepEqual(await down.cancel(id), {
    kind: 'unavailable',
    reason: 'http_status',
  });
  assert.deepEqual(await down.dispose(id), {
    kind: 'unavailable',
    reason: 'http_status',
  });
});
