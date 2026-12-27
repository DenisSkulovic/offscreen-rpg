// Specification: the plain Library changes a proposal and its files' texts ask for (SP-81, SP-293).
import { expect, test } from 'vitest';
import { toLibraryChanges } from './proposal-change.mapper.js';

test('SP-81 SP-293 each published file is a change with its text, and a missing one has none', () => {
  const proposal = {
    passage: { text: 'The tide went out.' },
    options: [{ label: 'Wait' }, { label: 'Go' }],
    publish: [
      { file: 'quay.md', path: 'places/quay.md', spoiler: false },
      { file: 'none.md', path: 'none.md', spoiler: true },
    ],
    remove: ['history/flood.md'],
    atHand: ['places/quay.md'],
  };

  const changes = toLibraryChanges(proposal, new Map([['quay.md', 'Stone.']]));

  expect(changes).toStrictEqual({
    publish: [
      { path: 'places/quay.md', text: 'Stone.', spoiler: false },
      { path: 'none.md', text: undefined, spoiler: true },
    ],
    remove: ['history/flood.md'],
  });
});
