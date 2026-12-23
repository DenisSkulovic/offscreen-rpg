// Specification: what a composition must supply (MEX-30).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { consumerOf } from '../../test/fixtures/image-job.js';
import { assertHooks, assertSupplied } from './image-job-composition.rules.js';

it('MEX-30 a consumer lacking any hook is refused by the hook’s name, and a complete one is taken', () => {
  assertHooks(consumerOf().consumer);
  for (const hook of ['lock', 'admit', 'prompt', 'finish', 'notify'] as const) {
    const partial = { ...consumerOf().consumer, [hook]: 'not a function' };
    assert.throws(
      () => {
        assertHooks(partial);
      },
      {
        name: 'TypeError',
        message: `image job: the consumer has no ${hook} hook`,
      },
    );
  }
});

it('MEX-30 a missing generator map or storage is refused by its name', () => {
  assertSupplied({}, 'generator map');
  for (const value of [undefined, null, 'storage']) {
    assert.throws(
      () => {
        assertSupplied(value, 'object storage');
      },
      {
        name: 'TypeError',
        message: 'image job: there is no object storage',
      },
    );
  }
});
