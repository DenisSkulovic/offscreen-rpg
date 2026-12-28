import type { LiveDocument } from '../reading/library-reading.types.js';
import type { LibraryChanges } from './library-change.types.js';

const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** A published entry, over the document it keeps, if it keeps one. */
function toPublishChange(
  { path, from, text }: LibraryChanges['publish'][number],
  existing: LiveDocument | undefined,
): unknown {
  const title = path.split('/').at(-1) ?? path;
  if (existing === undefined) {
    return {
      kind: 'create',
      path,
      title,
      mediaType: MEDIA_TYPE,
      body: text ?? '',
    };
  }
  return {
    kind: 'update',
    documentId: existing.documentId,
    expectedVersionId: existing.versionId,
    path,
    ...(from === undefined
      ? { body: text ?? '' }
      : { title, ...(text !== undefined && { body: text }) }),
  };
}

/** The edition changes these changes make against the live documents. */
export function toEditionChanges(
  { publish, remove }: LibraryChanges,
  live: ReadonlyMap<string, LiveDocument>,
): unknown[] {
  const movedAway = new Set(publish.map((p) => p.from));
  const changes = publish.map((entry) => {
    const stays = movedAway.has(entry.path) ? undefined : live.get(entry.path);
    const kept = entry.from === undefined ? stays : live.get(entry.from);
    return toPublishChange(entry, kept);
  });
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
