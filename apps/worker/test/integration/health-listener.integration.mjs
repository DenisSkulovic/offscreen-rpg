// The health surface on a real loopback listener; its answers are tested in memory by the unit tests.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { HealthServer } from '../../dist/host/health.server.js';

test('WRK-22 WRK-27: the health surface answers on its configured host until it closes', async () => {
  const server = await new HealthServer().listen(
    { live: () => true, started: () => true, ready: async () => true },
    '127.0.0.1',
    0,
    1_000,
  );
  const { address, port } = server.address();
  assert.equal(address, '127.0.0.1');
  const livez = () =>
    fetch(`http://127.0.0.1:${port}/livez`, {
      headers: { connection: 'close' },
    });
  try {
    const response = await livez();
    assert.equal(response.status, 200);
    assert.equal(await response.text(), '');
  } finally {
    server.close();
  }
  await assert.rejects(livez());
});
