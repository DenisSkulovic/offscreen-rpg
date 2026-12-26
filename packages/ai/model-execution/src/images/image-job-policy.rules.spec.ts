// Specification: a job's limits, quote, allocation, derived keys and polling (MEX-28, MEX-29, MEX-38).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  delegatingTo,
  generatorWith,
  jobOf,
} from '../../test/fixtures/image-job.js';
import {
  decidePollMs,
  imageJobAllocation,
  imageJobQuote,
  readDeadlineMs,
} from './image-job-policy.rules.js';

it('MEX-173: a job runs at most 10 minutes from its record, so a restart never extends it', () => {
  assert.equal(
    readDeadlineMs(jobOf({ deadline: '2026-06-01T12:10:00.000Z' })),
    Date.parse('2026-06-01T12:10:00.000Z'),
  );
});

it('MEX-149: a scripted job is polled every quarter of a second, a live one every 5 seconds', () => {
  assert.equal(decidePollMs(generatorWith()), 250);
  assert.equal(
    decidePollMs(delegatingTo(generatorWith(), { supplier: 'fal' })),
    5_000,
  );
  assert.equal(decidePollMs(undefined), 5_000);
});

it('MEX-29, MEX-163: the allocation of a job is the generator, its price for one megapixel', () => {
  const generator = generatorWith();
  assert.equal(imageJobQuote(generator), 40_000n);
  assert.deepEqual(imageJobAllocation(generator), {
    source: 'image',
    provider: 'scripted',
    item: 'fal-ai/scripted-image',
    maxMicrousd: 40_000n,
  });
});
// NEW
