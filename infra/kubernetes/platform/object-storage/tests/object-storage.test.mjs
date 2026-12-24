// Specification tests of the object storage platform: platform/object-storage/REQUIREMENTS.md (OS).
import test from 'node:test';

import { NOT_BUILT } from '../../../tests/render.mjs';

test(
  'OS-1 one S3-compatible server with persistent storage',
  NOT_BUILT('OS-1'),
);
test(
  'OS-2 apply creates each consumer bucket and never deletes one',
  NOT_BUILT('OS-2'),
);
test(
  'OS-4 bindings have the same keys in the cluster and outside it',
  NOT_BUILT('OS-4'),
);
test('OS-5 the endpoint is cluster-internal', NOT_BUILT('OS-5'));
test(
  'OS-6 the release test checks one consumer credential and its isolation',
  NOT_BUILT('OS-6'),
);
test(
  'OS-7 the store volume is kept when the release is removed',
  NOT_BUILT('OS-7'),
);
test('OS-8 expiry rules for a prefix come from values', NOT_BUILT('OS-8'));
test('OS-9 no expiry rule covers the illustrations prefix', NOT_BUILT('OS-9'));
