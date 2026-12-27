// A Library's live documents as a check is given them: by path, over the Library's reads in memory.
import type { LiveDocument } from '@offscreen/library';
import { MemoryLibraryReading } from '@offscreen/library/testing';

/** The reads of the Library of that id, which holds these documents; none has a text to read. */
export const libraryOver = (
  libraryId: string,
  live: ReadonlyMap<string, LiveDocument>,
) =>
  new MemoryLibraryReading({
    [libraryId]: [...live].map(([path, { documentId, ...held }]) => ({
      ...held,
      id: documentId,
      path,
      from: 0,
    })),
  });
