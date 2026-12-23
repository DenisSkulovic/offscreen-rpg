import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ReleaseValidationError } from '../release-tree/release-tree.errors.js';
import { availabilityOutcome, releaseRefusal } from './outcome.mapper.js';

test('PUB-7 availability lines name the outcome, whether it changed, and the operator label', () => {
  const ok = (archived: boolean, changed: boolean) =>
    availabilityOutcome('novelist', 'ops', {
      status: 'ok',
      profileId: 'p',
      archived,
      changed,
    });
  assert.deepEqual(ok(true, true), {
    line: 'novelist archived changed=true operator="ops"',
    ok: true,
  });
  assert.deepEqual(ok(false, false), {
    line: 'novelist restored changed=false operator="ops"',
    ok: true,
  });
  assert.deepEqual(
    availabilityOutcome('ghost', 'ops', {
      status: 'refused',
      code: 'not-found',
    }),
    { line: 'ghost refused:not-found operator="ops"', ok: false },
  );
  assert.deepEqual(
    availabilityOutcome('novelist', 'ops', {
      status: 'unknown',
      failure: { phase: 'commit', sqlstate: '08006' },
    }),
    {
      line: 'novelist unknown phase=commit sqlstate=08006 operator="ops"',
      ok: false,
    },
  );
});

test('PUB-2 PUB-11 a tree refusal is printed with its code, any other error as its own text', () => {
  assert.equal(
    releaseRefusal(new ReleaseValidationError('no-profiles', 'none found')),
    'no-profiles: none found',
  );
  assert.equal(releaseRefusal(new Error('ENOENT: gone')), 'ENOENT: gone');
});
