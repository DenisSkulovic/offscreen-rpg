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

const toRemoval = ({ documentId, versionId }: LiveDocument) => ({
  kind: 'remove',
  documentId,
  expectedVersionId: versionId,
});

/** The edition changes these changes make against the live documents. */
export function toEditionChanges(
  changes: LibraryChanges | LibraryReplacement,
  live: ReadonlyMap<string, LiveDocument>,
): unknown[] {
  if ('replaceWith' in changes) {
    // LIB-57: nothing of what is there now is revised.
    return [
      ...changes.replaceWith.map((entry) => toPublishChange(entry, undefined)),
      ...[...live.values()].map(toRemoval),
    ];
  }
  const { publish, remove } = changes;
  const movedAway = new Set(publish.map((p) => p.from));
  return [
    ...publish.map((entry) => {
      const stays = movedAway.has(entry.path)
        ? undefined
        : live.get(entry.path);
      const kept = entry.from === undefined ? stays : live.get(entry.from);
      return toPublishChange(entry, kept);
    }),
    ...remove.flatMap((path) => {
      const existing = live.get(path);
      return existing === undefined ? [] : [toRemoval(existing)];
    }),
  ];
}
