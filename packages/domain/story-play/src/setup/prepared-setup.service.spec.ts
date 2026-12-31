import { CONTEXT_CAPS } from '@offscreen/agents/turn';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createLibraryServices } from '@offscreen/library';
import { describe, expect, it } from 'vitest';
import { PreparedSetupService } from './prepared-setup.service.js';

const keeper = { path: 'characters/keeper.md', text: 'Ada keeps the light.' };
const setup = {
  prompt: 'A lighthouse.',
  documents: [keeper],
  atHand: [keeper.path],
};

/** The Library's check needs no database, so the real one judges. */
const { changes } = createLibraryServices(createDocumentCollectionServices());
const problemsOf = (changed: Partial<typeof setup>) =>
  new PreparedSetupService(changes).findProblems({ ...setup, ...changed });

const numbered = (count: number) =>
  Array.from({ length: count }, (_, n) => ({
    path: `${String(n)}.md`,
    text: `Document ${String(n)}.`,
  }));

describe('a prepared setup', () => {
  it('SP-447 is accepted when it breaks no rule of a written setup', () => {
    expect(problemsOf({})).toEqual([]);
  });

  it.each([
    ['no document', { documents: [], atHand: [] }, /at least 1/],
    ['65 documents', { documents: numbered(65), atHand: [] }, /at most 64/],
    [
      '21 documents at hand',
      {
        documents: numbered(21),
        atHand: numbered(21).map((document) => document.path),
      },
      /atHand/,
    ],
    ['one at hand that it does not hold', { atHand: ['gone.md'] }, /gone\.md/],
    ['a path used twice', { documents: [keeper, keeper] }, /published twice/],
    [
      'a path that the Library refuses',
      { documents: [{ path: 'a:b.md', text: 'Fog.' }], atHand: [] },
      /a:b\.md/,
    ],
    [
      'documents at hand that the first passage cannot be given',
      {
        documents: [
          { path: keeper.path, text: 'x'.repeat(CONTEXT_CAPS.inputBytes) },
        ],
      },
      /first passage/,
    ],
  ])('SP-447 is refused with %s', (_name, changed, problem) => {
    expect(problemsOf(changed)).toEqual(
      expect.arrayContaining([expect.stringMatching(problem)]),
    );
  });
});
