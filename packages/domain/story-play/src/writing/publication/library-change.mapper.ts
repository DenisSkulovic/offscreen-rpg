import type { LiveDocument } from '../../library/library.types.js';
import type { Proposal } from '../../schemas/proposal.schema.js';

export const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** The manager the story's Library is edited as (Document Collections trusts it, DC-34). */
export const toManager = (storyId: string, actorId: string) => ({
  scopeId: `story:${storyId}`,
  actorId,
});

/** The edition changes the proposal asks for, against the live documents. */
export function toLibraryChanges(
  proposal: Proposal,
  live: ReadonlyMap<string, LiveDocument>,
  files: ReadonlyMap<string, string>,
): unknown[] {
  const changes: unknown[] = [];
  for (const p of proposal.publish) {
    const body = files.get(p.file) ?? '';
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
  for (const path of proposal.remove) {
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
