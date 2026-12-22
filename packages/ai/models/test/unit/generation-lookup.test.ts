// MOD-21, MOD-22, MOD-24 through the exported lookup: the supplier's own cost text, identity
// checks, and reading again only on a transient miss.
import assert from 'node:assert/strict';
import test from 'node:test';
import { GENERATION_ID, KEY, MODEL, record } from '../fixtures/provider.ts';
import { lookupOpenRouterGeneration } from '../../dist/execution/index.js';

const input = () => ({
  generationId: GENERATION_ID,
  modelId: MODEL,
  providerId: 'openai',
  deadlineAtMs: Date.now() + 10_000,
});

test('MOD-21 MOD-22 the lookup reads the generation with the credential and returns the supplier cost text exactly', async () => {
  const seen: { url: string; authorization: string | null }[] = [];
  const receipt = await lookupOpenRouterGeneration(
    {
      apiKey: KEY,
      fetch: (url, init) => {
        seen.push({
          url: url instanceof URL ? url.href : '',
          authorization: new Headers(init?.headers).get('authorization'),
        });
        return Promise.resolve(record({}, '0.0001230'));
      },
    },
    input(),
  );
  assert.equal(seen.length, 1);
  assert.match(seen[0]?.url ?? '', /generation\?id=gen-fixture-1$/);
  assert.equal(seen[0]?.authorization, `Bearer ${KEY}`);
  assert.ok(receipt.kind === 'ok');
  assert.equal(receipt.totalCostLexeme, '0.0001230');
  assert.deepEqual(receipt.tokens, { prompt: 4, completion: 3 });
});

test('MOD-22 a record of another generation is never a known charge, and is not read again', async () => {
  let reads = 0;
  const receipt = await lookupOpenRouterGeneration(
    {
      apiKey: KEY,
      fetch: () => {
        reads += 1;
        return Promise.resolve(record({ id: 'gen-other' }));
      },
    },
    input(),
  );
  assert.equal(receipt.kind, 'unresolved');
  assert.equal(reads, 1);
});

const lookup = (
  responses: (() => Response | Promise<Response>)[],
  over: { signal?: AbortSignal } = {},
) => {
  let reads = 0;
  const result = lookupOpenRouterGeneration(
    {
      apiKey: KEY,
      fetch: () => {
        const next = responses[Math.min(reads, responses.length - 1)];
        reads += 1;
        return next === undefined
          ? Promise.reject(new Error('no response scripted'))
          : Promise.resolve(next());
      },
    },
    { ...input(), ...over },
  );
  return { result, reads: () => reads };
};

test('MOD-24 a malformed record or a refused credential is not read again', async () => {
  const bodies: [string, Response][] = [
    ['malformed-json', new Response('{nope', { status: 200 })],
    ['malformed-envelope', new Response('[]', { status: 200 })],
    ['http-401', new Response('{}', { status: 401 })],
    ['http-403', new Response('{}', { status: 403 })],
  ];
  for (const [reason, response] of bodies) {
    const run = lookup([() => response.clone()]);
    const receipt = await run.result;
    assert.ok(receipt.kind === 'unresolved', reason);
    assert.equal(receipt.reason, reason);
    assert.equal(run.reads(), 1, reason);
  }
});

test('MOD-24 a transient failure is read again and a later complete record is the charge', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: Date.now() });
  for (const first of [
    () => new Response('{}', { status: 503 }),
    () => new Response('{}', { status: 404 }),
    () => new Response(null, { status: 200 }),
    () => Promise.reject(new Error('network down')),
  ]) {
    const run = lookup([first, () => record()]);
    for (const reads of [1, 2]) {
      t.mock.timers.runAll();
      await new Promise((resolve) => setImmediate(resolve));
      assert.equal(run.reads(), reads);
    }
    const receipt = await run.result;
    assert.ok(receipt.kind === 'ok');
    assert.equal(run.reads(), 2);
  }
});

test('MOD-24 a caller abort ends the lookup as cancelled without another read', async () => {
  const controller = new AbortController();
  controller.abort();
  const run = lookup([() => Promise.reject(new Error('aborted'))], {
    signal: controller.signal,
  });
  const receipt = await run.result;
  assert.ok(receipt.kind === 'unresolved');
  assert.equal(receipt.reason, 'lookup-cancelled');
});

test('MOD-31 a record larger than the record bound is not read', async () => {
  const run = lookup([() => record({ padding: 'x'.repeat(70 * 1024) })]);
  const receipt = await run.result;
  assert.equal(receipt.kind, 'unresolved');
  assert.equal(run.reads(), 1);
});
