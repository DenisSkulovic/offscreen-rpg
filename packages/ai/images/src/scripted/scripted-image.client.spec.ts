import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { ScriptedGeneratorConfig } from '../image-job/image-generator.types.js';
import { ScriptedImageClient } from './scripted-image.client.js';

const base = {
  submit: 'accept',
  delayMs: 1000,
  result: 'success',
  image: 'valid',
  costUsd: '0.003',
} as const;
const job = {
  body: '{}',
  sha256: 's',
  quoteMicrousd: 1n,
  width: 256,
  height: 512,
};
const size = { width: 256, height: 512 };

function scripted(
  script: Partial<ScriptedGeneratorConfig['script']> = {},
  clock = { now: 1_000_000 },
) {
  const client = new ScriptedImageClient(
    { ...base, ...script },
    () => clock.now,
  );
  return { client, clock };
}

async function submitted(client: ScriptedImageClient): Promise<string> {
  const outcome = await client.submit(job);
  assert.ok(outcome.kind === 'accepted');
  return outcome.requestId;
}

test("PIX-54 a request id carries the clock's time and the size, and is a request id", async () => {
  const { client } = scripted();
  const id = await submitted(client);
  assert.match(id, /^[A-Za-z0-9-]{1,128}$/u);
  assert.match(id, /^scripted-1000000-256x512-/u);
  assert.notEqual(await submitted(client), id);
});

test('PIX-15 PIX-53 PIX-56 a scripted job is queued, running, then completed after its delay, and succeeds with a PNG acquired through validation', async () => {
  const { client, clock } = scripted();
  const id = await submitted(client);
  assert.deepEqual(await client.status(id), { kind: 'queued' });
  clock.now += 600;
  assert.deepEqual(await client.status(id), { kind: 'running' });
  clock.now += 400;
  assert.deepEqual(await client.status(id), { kind: 'completed' });
  const result = await client.result(id);
  assert.ok(result.kind === 'succeeded');
  const acquired = await client.acquire(result.image, size);
  assert.ok(acquired.kind === 'acquired');
  assert.equal(acquired.contentType, 'image/png');
  assert.equal(acquired.width, 256);
  assert.equal(acquired.height, 512);
});

test('PIX-54 another client with the same script answers a job the same, from its request id', async () => {
  const first = scripted();
  const id = await submitted(first.client);
  const second = scripted({}, { now: first.clock.now + 5000 });
  assert.deepEqual(await second.client.status(id), { kind: 'completed' });
  assert.equal((await second.client.result(id)).kind, 'succeeded');
});

test('PIX-54 PIX-55 a lost submission with a request id can be read by that id', async () => {
  const { client } = scripted({ submit: 'lost_with_id' });
  const outcome = await client.submit(job);
  assert.ok(outcome.kind === 'unknown' && outcome.requestId !== undefined);
  assert.equal((await client.status(outcome.requestId)).kind, 'queued');
});

test('PIX-55 PIX-56 an invalid scripted image goes through the same validation', async () => {
  const { client, clock } = scripted({ image: 'invalid' });
  const id = await submitted(client);
  clock.now += 1000;
  const result = await client.result(id);
  assert.ok(result.kind === 'succeeded');
  assert.deepEqual(await client.acquire(result.image, size), {
    kind: 'invalid',
    reason: 'signature',
  });
});

test('PIX-15 PIX-56 a scripted generator refuses a live URL or an unknown id, and finds a mismatched size', async () => {
  const { client, clock } = scripted();
  const id = await submitted(client);
  clock.now += 1000;
  const result = await client.result(id);
  assert.ok(result.kind === 'succeeded');
  for (const url of [
    'https://v3.fal.media/files/a.png',
    'scripted://image/unknown',
    // Long enough to be cut into a scripted id, so only the prefix refuses it.
    `scripted://other/${id}`,
  ]) {
    assert.deepEqual(await client.acquire({ url }, size), { kind: 'refused' });
  }
  assert.deepEqual(
    await client.acquire(result.image, { width: 512, height: 512 }),
    { kind: 'invalid', reason: 'dimensions' },
  );
});

test('PIX-43 an unknown request id is not_found, and its result expired', async () => {
  const { client } = scripted();
  const id = '764cabcf-b745-4b3e-ae38-1200304cf45b';
  assert.deepEqual(await client.status(id), { kind: 'not_found' });
  assert.deepEqual(await client.result(id), { kind: 'expired' });
});

test('PIX-55 cancel and dispose answer from the script', async () => {
  const { client } = scripted({ cancel: 'finished', dispose: 'not_finished' });
  assert.deepEqual(await client.cancel(), { kind: 'finished' });
  assert.deepEqual(await client.dispose(), { kind: 'not_finished' });
});
