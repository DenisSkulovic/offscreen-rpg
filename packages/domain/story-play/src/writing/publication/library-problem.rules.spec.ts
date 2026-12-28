// Specification: the words the Storyteller reads for what the Library finds wrong in a proposal's
// changes and in their edition, each naming the proposal's field (SP-62). Provider- and
// database-free.
import { expect, test } from 'vitest';
import type { ChangeProblem, EditionProblem } from '@offscreen/library';
import { toChangeWords, toEditionWords } from './library-problem.rules.js';

const SLASHES = 'must not start or end with "/" or contain an empty part';

/** The published entry a problem is about, where its words depend on it. */
const entry = { file: 'n.md', path: 'copy.md' };

test.each<{ violation: string; problem: ChangeProblem; words: string }>(
  [
    ['not_string', 'must be text'] as const,
    ['not_nfc', 'must use composed (NFC) characters'] as const,
    ['ill_formed', 'holds a broken character'] as const,
    ['too_long', 'is too long: at most 320 characters and 1024 bytes'] as const,
    ['too_many_segments', 'has too many parts: at most 16'] as const,
    ['empty_segment', SLASHES] as const,
    ['dot_segment', 'must not contain a "." or ".." part'] as const,
    [
      'forbidden_character',
      'must not contain a control character, a backslash or a colon',
    ] as const,
  ].map(([violation, rule]) => ({
    violation,
    problem: {
      code: 'invalid_path',
      field: 'publish',
      index: 0,
      path: 'p',
      violation,
    },
    words: `publish.0.path "p": ${rule}`,
  })),
)('SP-62 SP-294 a $violation path is told its rule', ({ problem, words }) => {
  expect(toChangeWords(problem, [entry])).toBe(words);
});

test.each<{ problem: ChangeProblem; words: string }>([
  {
    problem: {
      code: 'invalid_path',
      field: 'remove',
      index: 1,
      path: '/x',
      violation: 'empty_segment',
    },
    words: `remove.1 "/x": ${SLASHES}`,
  },
  {
    problem: {
      code: 'invalid_path',
      field: 'expected',
      index: 2,
      path: '/x',
      violation: 'empty_segment',
    },
    words: `atHand.2 "/x": ${SLASHES}`,
  },
  {
    problem: { code: 'published_twice', index: 1, path: 'new.md' },
    words: 'publish.1.path: new.md is published twice',
  },
  {
    problem: { code: 'removed_twice', index: 1, path: 'places' },
    words: 'remove.1: places is removed twice',
  },
  {
    problem: { code: 'also_published', index: 2, path: 'keeper.md' },
    words: 'remove.2: keeper.md is also published',
  },
  {
    problem: { code: 'nothing_to_remove', index: 3, path: 'gone.md' },
    words: 'remove.3: there is no document at gone.md',
  },
  {
    problem: { code: 'expected_absent', index: 0, path: 'places' },
    words:
      'atHand.0: there will be no document at places after this publication',
  },
  {
    problem: { code: 'folder_collision', path: 'places/q.md', other: 'places' },
    words:
      'publish: places is a document, so it cannot also be the folder of places/q.md',
  },
  {
    problem: { code: 'copy', index: 0, path: 'copy.md', holder: 'world/a.md' },
    words:
      'publish.0.path "copy.md": this text is identical to the Library document world/a.md, which stays as it is; publish only new or changed documents, or move it by giving from "world/a.md"',
  },
  {
    problem: {
      code: 'invalid_path',
      field: 'from',
      index: 0,
      path: '/x',
      violation: 'empty_segment',
    },
    words: `publish.0.from "/x": ${SLASHES}`,
  },
  {
    problem: { code: 'nothing_to_move', index: 0, path: 'gone.md' },
    words:
      'publish.0.from: there is no document at gone.md; give the path it has now, or leave from out to publish the file as a new document',
  },
  {
    problem: { code: 'moved_twice', index: 1, path: 'a.md' },
    words:
      'publish.1.from: a.md is already moved by another entry; a document has one new path',
  },
  {
    problem: { code: 'also_moved', index: 0, path: 'a.md' },
    words:
      'remove.0: a.md is also moved, which leaves nothing there; take it out of remove',
  },
  {
    problem: { code: 'occupied', index: 0, path: 'b.md' },
    words:
      'publish.0.path: b.md already holds a document; move or remove that one too, or choose another path',
  },
])(
  'SP-62 SP-293 SP-295 a $problem.code problem is told as: $words',
  ({ problem, words }) => {
    expect(toChangeWords(problem, [entry])).toBe(words);
  },
);

const EDITION_REFUSALS: { problem: EditionProblem; words: string }[] = [
  {
    problem: {
      code: 'refused_change',
      index: 0,
      part: 'body',
      reason: 'nul',
    },
    words:
      'publish.0.file: holds a NUL character; write the file again without it',
  },
  {
    problem: {
      code: 'refused_change',
      index: 1,
      part: 'body',
      reason: 'ill_formed',
    },
    words: 'publish.1.file: holds a broken character; write the file again',
  },
  {
    problem: {
      code: 'refused_change',
      index: 0,
      part: 'body',
      reason: 'too_large',
    },
    words:
      'publish.0.file: is too large for one document; split it into several',
  },
  {
    problem: {
      code: 'refused_change',
      index: 2,
      part: 'title',
      reason: 'text_bounds',
    },
    words:
      'publish.2.path: the title, the last part of the path: 1..200 characters without NUL',
  },
  {
    problem: {
      code: 'refused_change',
      index: 0,
      part: 'path',
      reason: 'dot_segment',
    },
    words: 'publish.0.path: must not contain a "." or ".." part',
  },
  {
    problem: { code: 'refused_edition', reason: 'too_many_changes' },
    words: 'changes: more than 256',
  },
  {
    problem: { code: 'refused_edition', reason: 'too_many_bytes' },
    words: 'changes: bodies exceed 8388608 bytes',
  },
  {
    problem: {
      code: 'refused_edition',
      reason: 'malformed',
      change: 1,
      part: 'mediaType',
    },
    words: 'changes.1.mediaType: is not accepted',
  },
];

test.each(EDITION_REFUSALS)(
  'SP-62 SP-294 a refusal of the edition is told as: $words',
  ({ problem, words }) => {
    expect(toEditionWords(problem)).toBe(words);
  },
);

const COPY: ChangeProblem = {
  code: 'copy',
  index: 0,
  path: 'copy.md',
  holder: 'world/a.md',
};

test('SP-285 SP-295 a copy of a document that another entry moves is not told to move it too', () => {
  const words = toChangeWords(COPY, [
    entry,
    { from: 'world/a.md', path: 'old/a.md' },
  ]);

  expect(words).toBe(
    'publish.0.path "copy.md": this text is identical to the Library document world/a.md, which stays as it is; publish only new or changed documents',
  );
});

test('SP-285 a move from nowhere without a file is not told to leave from out', () => {
  const words = toChangeWords(
    { code: 'nothing_to_move', index: 0, path: 'gone.md' },
    [{ from: 'gone.md', path: 'b.md' }],
  );

  expect(words).toBe(
    'publish.0.from: there is no document at gone.md; give the path it has now',
  );
});
