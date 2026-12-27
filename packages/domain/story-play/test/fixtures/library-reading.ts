// The documents and passages the specs of Story Play's LibraryService read, held in memory.
import { MemoryLibraryReading } from '@offscreen/library/testing';
import type { LibraryService } from '../../src/library/library.service.js';

export const OWN = 'own-library';

export const LORE = 'lore-library';

export const STORY = 'story';

export const settled = <T>(value: T) => Promise.resolve(value);

/** Documents over three editions: two that change, two that do not, and one whose text is lost. */
const LIBRARIES = {
  [OWN]: [
    { id: 'bell', path: 'notes/bell.md', from: 0, text: 'A bell.' },
    { id: 'bell', path: 'notes/bell.md', from: 2, text: '\nIt rings.\nTwice.' },
    { id: 'map', path: 'places/map.md', from: 1, text: 'The harbor.' },
    { id: 'map', path: 'places/map.md', from: 3, text: null },
    { id: 'plan', path: 'plan.md', from: 1, text: 'The twist.' },
    { id: 'stray', path: 'stray.md', from: 1, text: 'A stray note.' },
    { id: 'torn', path: 'torn.md', from: 3 },
  ],
  [LORE]: [{ id: 'tides', path: 'tides.md', from: 0, text: 'Low at noon.' }],
};

/** Pages of two documents, whatever is asked, so that every read has to follow them. */
export const reading = new MemoryLibraryReading(LIBRARIES, 2);

const EDITIONS: Readonly<Record<number, number | null>> = { 1: 1, 2: 2, 3: 3 };

export const records: ConstructorParameters<typeof LibraryService>[1] = {
  findPassage: (_tx, storyId, number) => {
    const libraryEdition = EDITIONS[number];
    return settled(
      libraryEdition === undefined
        ? undefined
        : {
            storyId,
            number,
            title: 'A passage',
            textId: 'text',
            options: [],
            profileRevision: 1,
            libraryEdition,
            atHand: number === 3 ? ['torn.md'] : ['notes/bell.md', 'gone.md'],
            stepId: 'step',
            publishedAt: '2026-06-01T12:00:00Z',
          },
    );
  },
  listPassageEditions: () =>
    settled(
      Object.entries(EDITIONS).map(([number, edition]) => ({
        number: Number(number),
        edition,
      })),
    ),
};
