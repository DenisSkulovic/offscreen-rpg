import type { LiveDocument } from '@offscreen/library';
import type { LibraryChanges } from './library.types.js';

export const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** The manager the story's Library is edited as (Document Collections trusts it, DC-34). */
export const toManager = (storyId: string, actorId: string) => ({
  scopeId: `story:${storyId}`,
  actorId,
});

/** The edition changes these changes make against the live documents. */
export function toEditionChanges(
  { publish, remove }: LibraryChanges,
  live: ReadonlyMap<string, LiveDocument>,
): unknown[] {
  const changes: unknown[] = [];
  for (const p of publish) {
    const body = p.text ?? '';
    const existing = live.get(p.path);
    changes.push(
      existing === undefined
        ? {
            kind: 'create',
            path: p.path,
            title: p.path.split('/').at(-1) ?? p.path,
            mediaType: MEDIA_TYPE,
            body,
          }
        : {
            kind: 'update',
            documentId: existing.documentId,
            expectedVersionId: existing.versionId,
            path: p.path,
            body,
          },
    );
  }
  for (const path of remove) {
    const existing = live.get(path);
    if (existing !== undefined) {
      changes.push({
        kind: 'remove',
        documentId: existing.documentId,
        expectedVersionId: existing.versionId,
      });
    }
  }
  return changes;
}
