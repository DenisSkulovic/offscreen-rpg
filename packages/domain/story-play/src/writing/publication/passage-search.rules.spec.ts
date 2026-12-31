// Specification: which passages a search finds, in what order, what it says of each and where it
// stops (SP-406, SP-409 to SP-411, SP-413).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  addPassages,
  goesOnSearching,
  SEARCH_GROUP,
  startSearch,
  toSearchResult,
  type ReadPassage,
  type SearchProgress,
} from './passage-search.rules.js';

const passage = (number: number, text?: string, title = ''): ReadPassage => ({
  number,
  title,
  ...(text !== undefined && { text }),
});

/** A group of passages numbered down from `newest`. */
const group = (newest: number, size = SEARCH_GROUP, text = 'calm sea') =>
  Array.from({ length: size }, (_, i) => passage(newest - i, text));

const search = (words: string[], passages: ReadPassage[], before = 100) =>
  toSearchResult(addPassages(startSearch(before), words, passages));

it('SP-406 more different words come first, then more in one paragraph, then the later passage', () => {
  const result = search(
    ['tide', 'bell'],
    [
      passage(5, 'nothing here'),
      passage(4, 'the tide'),
      passage(3, 'the tide\n\nthe bell'),
      passage(2, 'the tide and the bell'),
      passage(1, 'a tide, a bell'),
      passage(6, 'the bell'),
    ],
  );
  assert.deepEqual(
    result.matches.map((match) => match.number),
    [2, 1, 3, 6, 4],
  );
  assert.equal(result.found, 5);
});

it('SP-409 a match gives the number, the title if any, the offset of its best paragraph and the words around the first found', () => {
  const long = `${'a '.repeat(200)}Belltower ${'b '.repeat(200)}`;
  const result = search(
    ['bell'],
    [passage(2, `First.\n\n${long}`, 'Night'), passage(1, 'The bell.\nNo.')],
  );
  const [first, second] = result.matches;
  assert.deepEqual(second, { number: 1, offset: 0, excerpt: 'The bell.' });
  assert.ok(first);
  assert.deepEqual(
    [first.number, first.title, first.offset],
    [2, 'Night', 'First.\n\n'.length],
  );
  assert.equal(first.excerpt.length, 200);
  assert.ok(long.includes(first.excerpt));
  assert.ok(first.excerpt.slice(0, 100).includes('Belltower'));
});

it('SP-409 an excerpt is never cut inside a character, also at the end of a long paragraph', () => {
  const [match] = search(
    ['bell'],
    [passage(1, `${'\u{1F600}'.repeat(200)} bell`)],
  ).matches;
  assert.ok(match);
  assert.ok(match.excerpt.isWellFormed());
  assert.ok(match.excerpt.length <= 200);
  assert.ok(match.excerpt.endsWith(' bell'));
});

it('SP-410 SP-413 at most 10 matches are listed and all are counted', () => {
  const result = search(['calm'], group(60));
  assert.deepEqual(
    result.matches.map((match) => match.number),
    [60, 59, 58, 57, 56, 55, 54, 53, 52, 51],
  );
  assert.equal(result.found, 50);
  assert.equal(result.next, 11);
});

it('SP-410 a short group or the first passage ends the search without a number to go on from', () => {
  const short = addPassages(startSearch(4), ['x'], group(3, 3));
  assert.equal(goesOnSearching(short), false);
  assert.deepEqual(toSearchResult(short), { matches: [], found: 0 });
  const whole = addPassages(startSearch(51), ['x'], group(50));
  assert.equal(goesOnSearching(whole), false);
  assert.deepEqual(toSearchResult(whole), { matches: [], found: 0 });
  assert.equal(goesOnSearching(startSearch(1)), false);
});

/** Full groups until the search stops by itself. */
function readOn(start: SearchProgress, text: string): SearchProgress {
  let progress = start;
  while (goesOnSearching(progress)) {
    progress = addPassages(
      progress,
      ['x'],
      group(progress.before - 1, SEARCH_GROUP, text),
    );
  }
  return progress;
}

it('SP-413 SP-410 a search ends at 1,000 passages and says where to go on, without matches too', () => {
  assert.deepEqual(toSearchResult(readOn(startSearch(1200), 'calm')), {
    matches: [],
    found: 0,
    next: 200,
  });
});

it('SP-413 a search ends after the group that passes 32 MiB of text', () => {
  // A group of 50 letters of two bytes each brings the text to the limit; the next one passes it.
  const almost = {
    ...startSearch(1200),
    textBytes: 32 * 1024 * 1024 - 50 * 2,
  };
  assert.equal(toSearchResult(readOn(almost, 'ы')).next, 1100);
});

it('SP-411 a passage whose text cannot be read is named as unread', () => {
  assert.deepEqual(
    search(['bell'], [passage(3), passage(2, 'bell'), passage(1)], 4),
    {
      matches: [{ number: 2, offset: 0, excerpt: 'bell' }],
      found: 1,
      unread: [3, 1],
    },
  );
});
