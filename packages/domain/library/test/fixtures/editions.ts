// The documents both kinds of Library spec read, held in memory.
import { MemoryLibraryReading } from '@offscreen/library/testing';

export const OWN = 'own-library';

const MANY = 'many-documents';

const numbered = Array.from({ length: 51 }, (_, n) => ({
  id: `d${String(100 + n)}`,
  path: `notes/${String(100 + n)}.md`,
  from: 1,
  text: 'A note.',
}));

/** `OWN` changes over three editions; `MANY` holds one document more than a page. */
const LIBRARIES = {
  [OWN]: [
    { id: 'bell', path: 'notes/bell.md', from: 0, text: 'A bell.' },
    { id: 'bell', path: 'notes/bell.md', from: 2, text: 'It rings.' },
    { id: 'map', path: 'places/map.md', from: 1, text: 'The harbor.' },
    { id: 'map', path: 'places/map.md', from: 3, text: null },
    { id: 'plan', path: 'plan.md', from: 1, text: 'The twist.' },
    { id: 'torn', path: 'torn.md', from: 3 },
  ],
  [MANY]: numbered,
  other: [{ id: 'tides', path: 'tides.md', from: 0, text: 'Low at noon.' }],
};

export const MANY_EDITION = { collectionId: MANY, edition: 1 };

export const own = (edition: number) => ({ collectionId: OWN, edition });

export const reading = new MemoryLibraryReading(LIBRARIES);
