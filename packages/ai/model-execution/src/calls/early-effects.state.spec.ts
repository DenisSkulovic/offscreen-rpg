// Specification: the provider ids one stream has named and their pending records (MEX-12).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { EarlyEffectsState } from './early-effects.state.js';

it('MEX-12 an id is new only the first time it is named', () => {
  const early = new EarlyEffectsState();
  assert.deepEqual(
    ['a', 'a', 'b'].map((id) => early.note(id)),
    [true, false, true],
  );
});

it('MEX-13 the records are waited for, one that fails included', async () => {
  const early = new EarlyEffectsState();
  const done: string[] = [];
  early.track(Promise.reject(new Error('refused')));
  early.track(
    new Promise<void>((resolve) => setImmediate(resolve)).then(() => {
      done.push('recorded');
    }),
  );
  await early.settled();
  assert.deepEqual(done, ['recorded']);
});
