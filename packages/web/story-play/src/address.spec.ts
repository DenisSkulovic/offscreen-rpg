import { describe, expect, it } from 'vitest';
import { journalEntryId, readPassageNumber } from './address';

describe('address', () => {
  it.each([
    ['1', 1],
    ['12', 12],
    ['0', null],
    ['-1', null],
    ['1.5', null],
    ['first', null],
    ['', null],
  ])('SPW-24 the address part %j names the passage %s', (part, number) => {
    expect(readPassageNumber(part)).toBe(number);
  });

  it('SPW-30 names the place of a passage in the journal', () => {
    expect(journalEntryId(3)).toBe('entry-3');
  });
});
