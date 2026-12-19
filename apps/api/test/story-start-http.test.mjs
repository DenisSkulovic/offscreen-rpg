import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ID, withApp } from './fixtures/library-app.mjs';

const calls = [];
const storyPlay = {
  start: async (_actor, body) => {
    calls.push(['start', body.clientKey]);
    return { storyId: ID, stepId: null, replayed: false };
  },
  readStart: async (_actor, clientKey) => {
    calls.push(['readStart', clientKey]);
    return { state: 'being_started', storyId: ID };
  },
  readStartOffer: async (_actor, mode) =>
    mode === 'live'
      ? { maximum: '500' }
      : mode === 'scripted'
        ? { refused: 'mode_unavailable' }
        : { refused: 'invalid_input' },
};

test('SP-200 the start offer is served and refused by status', async () => {
  await withApp({ story: { storyPlay } }, async (get) => {
    const offer = await get('stories/start-offer?mode=live');
    assert.deepEqual([offer.status, offer.body], [200, { maximum: '500' }]);
    const unavailable = await get('stories/start-offer?mode=scripted');
    assert.deepEqual(
      [unavailable.status, unavailable.body.code],
      [422, 'mode_unavailable'],
    );
    const invalid = await get('stories/start-offer?mode=other');
    assert.deepEqual(
      [invalid.status, invalid.body.code],
      [400, 'invalid_input'],
    );
  });
});

test('API-32 a start answers the start state under its client key', async () => {
  await withApp({ story: { storyPlay } }, async (get, _owner, raw) => {
    const response = await raw('stories', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ clientKey: 'k1' }),
    });
    assert.equal(response.status, 202);
    assert.deepEqual(await response.json(), {
      state: 'being_started',
      storyId: ID,
    });
    assert.deepEqual(calls, [
      ['start', 'k1'],
      ['readStart', 'k1'],
    ]);
    const read = await get('stories/starts/k1');
    assert.deepEqual(read.body, { state: 'being_started', storyId: ID });
  });
});
