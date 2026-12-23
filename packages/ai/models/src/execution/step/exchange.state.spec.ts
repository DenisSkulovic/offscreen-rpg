import assert from 'node:assert/strict';
import test from 'node:test';
import { Exchange } from './exchange.state.js';

const tick = () => new Promise((resolve) => setImmediate(resolve));

test('MOD-17: the exchange remembers that the permit was asked and whether it refused, giving the port the bytes', () => {
  const bytes = new Uint8Array([1]);
  for (const permitted of [true, false]) {
    const seen: Uint8Array[] = [];
    const exchange = new Exchange({
      consume: (given) => (seen.push(given), permitted),
    });
    assert.deepEqual([exchange.asked, exchange.refused], [false, false]);
    assert.equal(exchange.consume(bytes), permitted);
    assert.deepEqual([exchange.asked, exchange.refused], [true, !permitted]);
    assert.deepEqual(seen, [bytes]);
  }
});

test('MOD-20: the first id is reported once; the outcome keeps it and the first different one', async () => {
  const reported: string[] = [];
  const exchange = new Exchange({
    consume: () => true,
    onEffectId: (id) => void reported.push(id),
  });
  for (const id of ['a', 'a', 'b', 'c']) {
    exchange.onEffectId(id);
  }
  await tick();
  assert.deepEqual(exchange.effectIds, ['a', 'b']);
  assert.deepEqual(reported, ['a']);
});
