import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  compositionDigest,
  type Composition,
} from '../../src/execution/composition-digest.js';

const composition: Composition = {
  profileRevisionId: 'rev-1',
  skillVersionIds: ['skill-b', 'skill-a'],
  toolBindingVersion: 'tools-1',
  writerPolicyVersion: 'policy-1',
  routeId: 'writer',
  routeVersion: '1',
  caps: { capMicrousd: '100', maxSteps: 8, maxPhysicalDispatches: 12 },
};

test('the digest ignores skill order and does not reorder the input', () => {
  assert.match(compositionDigest(composition), /^[0-9a-f]{64}$/);
  assert.equal(
    compositionDigest(composition),
    compositionDigest({
      ...composition,
      skillVersionIds: ['skill-a', 'skill-b'],
    }),
  );
  assert.deepEqual(composition.skillVersionIds, ['skill-b', 'skill-a']);
});

test('every part of the composition changes the digest', () => {
  const changes: Partial<Composition>[] = [
    { profileRevisionId: 'rev-2' },
    { skillVersionIds: ['skill-a'] },
    { toolBindingVersion: 'tools-2' },
    { writerPolicyVersion: 'policy-2' },
    { routeId: 'other' },
    { routeVersion: '2' },
    { caps: { ...composition.caps, capMicrousd: '101' } },
    { caps: { ...composition.caps, maxSteps: 9 } },
    { caps: { ...composition.caps, maxPhysicalDispatches: 13 } },
  ];
  const digests = changes.map((change) =>
    compositionDigest({ ...composition, ...change }),
  );
  assert.equal(
    new Set([compositionDigest(composition), ...digests]).size,
    changes.length + 1,
  );
});
