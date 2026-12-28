import type { LiveDocument } from '../reading/library-reading.types.js';
import type {
  LibraryChanges,
  LibraryReplacement,
} from './library-change.types.js';

const MEDIA_TYPE = 'text/plain; charset=utf-8';

/** A published entry, over the document it keeps, if it keeps one. */
function toPublishChange(
  { path, from, text }: LibraryChanges['publish'][number],
  existing: LiveDocument | undefined,
): unknown {
  const title = path.split('/').at(-1) ?? path;
  if (existing === undefined) {
    if (from !== undefined) {
      throw new Error('Library edition refused: no document to move');
    }
    return {
      kind: 'create',
      path,
      title,
      mediaType: MEDIA_TYPE,
      body: text ?? '',
    };
  }
  // A move keeps the text it is given none for; to its own path it keeps the title too.
  const body = from === undefined ? (text ?? '') : text;
  return {
    kind: 'update',
    documentId: existing.documentId,
    expectedVersionId: existing.versionId,
    path,
    ...(from !== undefined && from !== path && { title }),
    ...(body !== undefined && { body }),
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

/** LIB-52: a replacement as the changes that it makes of the documents live now. */
export function toNamedChanges(
  changes: LibraryChanges | LibraryReplacement,
  live: ReadonlyMap<string, LiveDocument>,
): LibraryChanges {
  if (!('replaceWith' in changes)) {
    return changes;
  }
  const kept = new Set(changes.replaceWith.map(({ path }) => path));
  return {
    publish: changes.replaceWith,
    remove: [...live.keys()].filter((path) => !kept.has(path)),
  };
}
