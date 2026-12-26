// Specification tests of the object storage platform: platform/object-storage/REQUIREMENTS.md (OS).
import { test } from 'vitest';

test.todo('OS-1 one S3-compatible server with persistent storage');
test.todo('OS-2 apply creates each consumer bucket and never deletes one');
test.todo('OS-3 a consumer credential opens its own bucket only');
test.todo('OS-4 bindings have the same keys in the cluster and outside it');
test.todo('OS-5 the endpoint is cluster-internal');
test.todo(
  'OS-6 the release test checks one consumer credential and its isolation',
);
test.todo('OS-8 expiry rules for a prefix come from values');
test.todo('OS-9 no expiry rule covers the image-jobs prefix');
test.todo('OS-10 the release test reads the expiry rule of the payload prefix');
test.todo('OS-11 a taken name is refused when a free one was asked for');
test.todo('OS-12 a deleted object leaves no earlier version');
