// A Library's live documents as Document Collections lists them, for the Library's own check.
import type { createLibraryServices, LiveDocument } from '@offscreen/library';

type Reading = Parameters<typeof createLibraryServices>[0]['reading'];

const unasked = () => {
  throw new Error('a check asked for more than the list of documents');
};

export const libraryOver = (
  live: ReadonlyMap<string, LiveDocument>,
): Reading => ({
  listDocumentsAt: () =>
    Promise.resolve({
      kind: 'ok',
      documents: [...live].map(([path, document]) => ({
        ...document,
        path,
        title: path,
        mediaType: 'text/plain',
        labels: [],
        utf8Bytes: 1,
      })),
    }),
  listDocumentsByPathAt: unasked,
  readDocumentAt: unasked,
  readDocumentHistory: unasked,
  readEditionChanges: unasked,
});
