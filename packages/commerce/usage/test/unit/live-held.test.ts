import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { liveHeld } from '../../src/reads.js';

/** A database whose live queries find a row only for the named state. */
const holding = (state: 'operation' | 'call' | 'nothing') =>
  scriptedDatabase(({ text }) => {
    if (state === 'operation' && text.includes('closed_at is null')) {
      return [{ '?column?': 1 }];
    }
    if (state === 'call' && text.includes("a.state = 'authorized'")) {
      return [{ '?column?': 1 }];
    }
    return [];
  }).db;

test('USG-59 the live restriction is held by an open live operation or an authorized live call, and free otherwise', async () => {
  assert.deepEqual(await liveHeld(holding('operation')), { status: 'held' });
  assert.deepEqual(await liveHeld(holding('call')), { status: 'held' });
  assert.deepEqual(await liveHeld(holding('nothing')), { status: 'free' });
});
