import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  OBJECTS_BUCKET,
  bucketListed,
  bucketNamesFromWeedList,
} from './object-storage-bucket.ts';

const SAMPLE_LISTING = `  offscreen-dev\tsize:0\tlogical:0\tchunk:0
  other-bucket\tsize:1\tlogical:1\tchunk:0
`;

test('bucketNamesFromWeedList reads the first column from weed shell listing lines', () => {
  assert.deepEqual(bucketNamesFromWeedList(SAMPLE_LISTING), [
    'offscreen-dev',
    'other-bucket',
  ]);
  assert.deepEqual(bucketNamesFromWeedList(''), []);
  assert.deepEqual(bucketNamesFromWeedList('\n  \n'), []);
});

test.todo(
  'DEV-40 the generated key opens this checkout’s bucket alone and manages nothing',
);

test('DEV-11 bucketListed detects the development bucket without partial-name matches', () => {
  assert.equal(OBJECTS_BUCKET, 'offscreen-dev');
  assert.equal(bucketListed(SAMPLE_LISTING, OBJECTS_BUCKET), true);
  assert.equal(bucketListed(SAMPLE_LISTING, 'offscreen-dev-extra'), false);
  assert.equal(bucketListed('', OBJECTS_BUCKET), false);
});
