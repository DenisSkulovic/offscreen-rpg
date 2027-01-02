import { describe, expect, it } from 'vitest';
import { exceedsMarkdownLimits } from './markdown-limits';

describe('what is read as Markdown', () => {
  it.each([
    ['nothing', ''],
    ['a document that begins with indented code', '    let a = 1;\n'],
    ['numbers and signs inside a line', 'a - b > c. 1. d '.repeat(3000)],
    ['windows line endings', 'a\r\n'.repeat(4999)],
  ])('DV-26 %s is within the limits', (...[, body]) => {
    expect(exceedsMarkdownLimits(body)).toBe(false);
  });

  it.each([
    ['a body far too long', '>'.repeat(5_000_000)],
    ['marks and indentation together', `${' '.repeat(120)}${'>'.repeat(50)}`],
    ['marks with tabs between them', '-\t'.repeat(101)],
  ])('DV-26 %s is beyond them', (...[, body]) => {
    expect(exceedsMarkdownLimits(body)).toBe(true);
  });
});
