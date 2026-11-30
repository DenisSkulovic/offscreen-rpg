/**
 * Deliberate negative fixture (NEXT-E1-15 T03). Checked by
 * `node scripts/repo-tools/web-lint-negatives.mjs`, which expects the raw
 * protected unversioned browser calls below to fail.
 */
export async function rawProtectedFetch(storyId: string) {
  await fetch('/api/stories');
  await fetch(`/api/stories/${storyId}/chamber`, { method: 'PUT' });
  return new EventSource(`/api/stories/${storyId}/updates`);
}
