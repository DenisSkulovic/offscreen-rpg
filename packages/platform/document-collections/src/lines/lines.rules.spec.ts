import { expect, test } from 'vitest';
import { mastraGrep, seenIn } from '../../test/fixtures/mastra-grep.js';
import { extractLines } from './lines.rules.js';

const BODIES = [
  {
    name: 'mixed line ends',
    body: '\uFEFFfoo 🚀 foo\r\nbar foo\n\nfoo$\n🚀 end foo\r\n  indented\nlast foo',
  },
  { name: 'one word', body: 'foo' },
  { name: 'no text', body: '' },
  { name: 'empty lines', body: 'x\n\n\nfoo\n' },
];

const PATTERNS = ['foo', '^foo', 'foo$', 'o+', '^$', '🚀', '^\\s*in', 'FOO'];

const OPTIONS = [
  { caseSensitive: true, contextLines: 0, flags: 'g' },
  { caseSensitive: false, contextLines: 2, flags: 'gi' },
];

test.each(
  BODIES.flatMap((body) =>
    PATTERNS.flatMap((pattern) =>
      OPTIONS.map((options) => ({ ...body, ...options, pattern })),
    ),
  ),
)(
  'DC-54 DC-137 /$pattern/$flags with $contextLines context lines finds in $name what the grep of Mastra finds',
  async ({ body, pattern, caseSensitive, contextLines, flags }) => {
    const expected = await mastraGrep(body, {
      pattern,
      caseSensitive,
      contextLines,
    });

    const { matches, truncatedBy } = extractLines(
      body,
      new RegExp(pattern, flags),
      { contextLines },
    );

    expect(truncatedBy).toBe(undefined);
    expect(seenIn(matches)).toStrictEqual(expected);
  },
);

test('DC-54 DC-137 a column is a UTF-16 index, and a line keeps its BOM and CR', () => {
  const { matches } = extractLines('\uFEFF🚀 x\r\nfoo\r', /x|foo/g);

  expect(matches).toStrictEqual([
    { line: 1, column: 4, text: '\uFEFF🚀 x\r' },
    { line: 2, column: 0, text: 'foo\r' },
  ]);
});

test('DC-54 a line with several occurrences is one match', () => {
  const { matches } = extractLines('a a a\na', /a/g);

  expect(matches.map(({ line }) => line)).toStrictEqual([1, 2]);
});

test.each([
  {
    bounds: { maxCountPerFile: 2 },
    lines: [1, 2],
    truncatedBy: 'maxCountPerFile',
  },
  {
    bounds: { maxTotalMatches: 1 },
    lines: [1],
    truncatedBy: 'maxTotalMatches',
  },
  { bounds: { maxCountPerFile: 3 }, lines: [1, 2, 3], truncatedBy: undefined },
])(
  'DC-54 DC-137 of three matching lines, $bounds gives $lines and names $truncatedBy as the bound that cut',
  ({ bounds, lines, truncatedBy }) => {
    const found = extractLines('a\na\na', /a/g, bounds);

    expect(found.matches.map(({ line }) => line)).toStrictEqual(lines);
    expect(found.truncatedBy).toBe(truncatedBy);
  },
);

test('DC-54 a total of 0 gives no match', () => {
  expect(extractLines('a', /a/g, { maxTotalMatches: 0 }).matches).toStrictEqual(
    [],
  );
});
