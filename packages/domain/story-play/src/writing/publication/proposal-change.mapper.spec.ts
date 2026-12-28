// Specification: the plain Library changes a proposal and its files' texts ask for (SP-81, SP-293).
import { expect, test } from 'vitest';
import { toLibraryChanges } from './proposal-change.mapper.js';

test('SP-81 SP-293 each published file is a change with its text, and a missing one has none', () => {
  const proposal = {
    passage: { text: 'The tide went out.' },
    options: [{ label: 'Wait' }, { label: 'Go' }],
    publish: [
      { file: 'quay.md', path: 'places/quay.md' },
      { file: 'none.md', path: 'none.md' },
    ],
    remove: ['history/flood.md'],
    atHand: ['places/quay.md'],
  };

  const changes = toLibraryChanges(proposal, new Map([['quay.md', 'Stone.']]));

  expect(changes).toStrictEqual({
    publish: [
      { path: 'places/quay.md', text: 'Stone.' },
      { path: 'none.md', text: undefined },
    ],
    remove: ['history/flood.md'],
  });
});

test('SP-342 a move is a change with the earlier path, and without a file it has no text', () => {
  const proposal = {
    passage: { text: 'The tide went out.' },
    options: [{ label: 'Wait' }, { label: 'Go' }],
    publish: [
      { from: 'a.md', path: 'b.md' },
      { file: 'quay.md', from: 'quay.md', path: 'places/quay.md' },
    ],
    remove: [],
    atHand: [],
  };

  const changes = toLibraryChanges(proposal, new Map([['quay.md', 'Stone.']]));

  expect(changes).toStrictEqual({
    publish: [
      { from: 'a.md', path: 'b.md', text: undefined },
      { from: 'quay.md', path: 'places/quay.md', text: 'Stone.' },
    ],
    remove: [],
  });
});
