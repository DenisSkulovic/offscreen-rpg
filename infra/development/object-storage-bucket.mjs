// Parses SeaweedFS `weed shell` output for `s3.bucket.list` (same check as compose.objects.yaml health).
import { OBJECTS_BUCKET } from './config/objects.mjs';

export { OBJECTS_BUCKET };

/** @param {string} listing */
export function bucketNamesFromWeedList(listing) {
  const names = [];
  for (const line of listing.split('\n')) {
    const name = line.trimStart().split(/\s+/)[0];
    if (name) names.push(name);
  }
  return names;
}

/** @param {string} listing @param {string} bucket */
export function bucketListed(listing, bucket) {
  return bucketNamesFromWeedList(listing).includes(bucket);
}
