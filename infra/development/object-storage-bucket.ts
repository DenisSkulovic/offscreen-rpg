// Parses SeaweedFS `weed shell` output for `s3.bucket.list` (same check as compose.objects.yaml health).
export { OBJECTS_BUCKET } from './config/objects.ts';

export function bucketNamesFromWeedList(listing: string): string[] {
  return listing
    .split('\n')
    .map((line) => line.trimStart().split(/\s+/)[0] ?? '')
    .filter((name) => name !== '');
}

export function bucketListed(listing: string, bucket: string): boolean {
  return bucketNamesFromWeedList(listing).includes(bucket);
}
