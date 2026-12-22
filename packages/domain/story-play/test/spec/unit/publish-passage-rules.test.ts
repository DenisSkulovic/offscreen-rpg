// Specification: what a publication does with a sealed attempt, from the locked rows and Usage's
// answers (SP-80, SP-82). The reads, locks and writes are proved in publication.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  decideAfterClose,
  decideDelivery,
  settledOutcome,
} from '../../../src/publishing-a-passage/publish-passage.rules.js';

const mine = { state: 'sealed', executionRef: 'run-1' } as const;
const open = { publishedPassage: null };

it('SP-80 an attempt its own execution sealed goes on; any other execution or state is refused', () => {
  assert.equal(settledOutcome(mine, open, 'run-1'), undefined);
  assert.deepEqual(settledOutcome(mine, open, 'run-2'), { state: 'refused' });
  for (const state of ['admitted', 'running', 'failed', 'fenced'] as const) {
    assert.deepEqual(settledOutcome({ ...mine, state }, open, 'run-1'), {
      state: 'refused',
    });
  }
});

it('SP-82 a step that has its passage answers with it, whoever asks', () => {
  for (const [attempt, execution] of [
    [mine, 'run-2'],
    [{ ...mine, state: 'published' }, 'run-1'],
    [{ ...mine, state: 'failed' }, 'run-1'],
  ] as const) {
    assert.deepEqual(
      settledOutcome(attempt, { publishedPassage: 3 }, execution),
      { state: 'published', passage: 3 },
    );
  }
});

it('SP-80 publication needs the operation clear: closed it is cancelled, anything else is a defect and never waits', () => {
  assert.deepEqual(
    [decideDelivery('clear'), decideDelivery('closed')],
    ['publish', 'cancel'],
  );
  assert.throws(() => decideDelivery('blocked'), /is blocked/);
  assert.throws(() => decideDelivery('absent'), /is absent/);
  assert.throws(() => decideDelivery('denied'), /is denied/);
});

it('SP-80 SP-81 a publication stands only on its own close: one that lost to another is cancelled, a refused one is a defect', () => {
  assert.equal(decideAfterClose('closed'), 'keep');
  assert.equal(decideAfterClose('conflict'), 'cancel');
  assert.throws(
    () => decideAfterClose('denied'),
    /delivered close refused: denied/,
  );
});
