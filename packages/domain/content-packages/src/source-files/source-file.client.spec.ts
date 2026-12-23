import assert from 'node:assert/strict';
import test from 'node:test';
import { SourceFileClient } from './source-file.client.js';

// Only what the client decides before it touches a file; reading is proven in test/integration.

const client = new SourceFileClient();

test('CPK-18 a byte bound that is not a whole number of zero or more is refused', async () => {
  for (const bound of [-1, 1.5, Number.NaN, Infinity, 2 ** 53]) {
    await assert.rejects(
      client.readFile('/root', 'x', bound),
      /byte limit is invalid: x/,
      String(bound),
    );
  }
});

test('CPK-18 a bound of zero is valid, and the path is judged next', async () => {
  await assert.rejects(
    client.readFile('/root', '../x', 0),
    /path is invalid: \.\.\/x/,
  );
});
