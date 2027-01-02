import { describe, expect, it } from 'vitest';
import { exceedsMarkdownLimits } from './markdown-limits';

describe('what is read as Markdown', () => {
  it.each([
    ['nothing', ''],
    ['a document that begins with indented code', '    let a = 1;\n'],
    ['numbers and signs inside a line', 'a - b > c. 1. d '.repeat(3000)],
    ['windows line endings', 'a\r\n'.repeat(1999)],
    ['as many list marks as may be', '- - a\n'.repeat(1000)],
    ['as many numbered marks as may be', '1. 1. a\n'.repeat(1000)],
  ])('DV-26 %s is within the limits', (...[, body]) => {
    expect(exceedsMarkdownLimits(body)).toBe(false);
  });

  it.each([
    ['a body far too long', '>'.repeat(5_000_000)],
    ['one list mark more', `${'- - a\n'.repeat(1000)}- a`],
    ['one numbered mark more', `${'1) 1) a\n'.repeat(1000)}1) a`],
    ['marks and indentation together', `${' '.repeat(80)}${'>'.repeat(21)}`],
    ['marks with tabs between them', '-\t'.repeat(21)],
    // What the parser pays for each closing mark grows with everything before it.
    ['emphasis after escapes', `${'\\'.repeat(20_000)}a ${'a* '.repeat(2000)}`],
    ['emphasis after code', `${'`a` '.repeat(2000)}${'a* '.repeat(100)}`],
    ['emphasis after references', `${'&#1; '.repeat(4000)}a*`],
    ['emphasis after tags', `${'<a> '.repeat(4000)}a*`],
    // A matched pair goes through every line between its marks again.
    [
      'pairs around many lines',
      `${'*a '.repeat(1400)}x\n${'\tb  \n'.repeat(3000)}${'c* '.repeat(1400)}`,
    ],
    [
      'pictures around many escapes',
      `${'!['.repeat(100)}${'\\!'.repeat(40_000)}${'](b)'.repeat(100)}`,
    ],
    // What follows a quote mark deepens a list inside the quote as indentation does.
    [
      'spaces after a quote mark',
      Array.from({ length: 60 }, (_, k) => `> ${'  '.repeat(k)}- a`).join('\n'),
    ],
    [
      'tabs after a quote mark',
      Array.from({ length: 60 }, (_, k) => `> ${'\t'.repeat(k)}- a`).join('\n'),
    ],
  ])('DV-26 %s is beyond them', (...[, body]) => {
    expect(exceedsMarkdownLimits(body)).toBe(true);
  });
});
