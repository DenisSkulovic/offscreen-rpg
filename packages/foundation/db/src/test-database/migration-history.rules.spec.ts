import { expect, test } from 'vitest';

import { cutJournal, nameTemplate } from './migration-history.rules.js';

const JOURNAL = JSON.stringify({
  version: '7',
  entries: [
    { idx: 0, tag: '0000_a', when: 1 },
    { idx: 1, tag: '0001_b', when: 2 },
    { idx: 2, tag: '0002_c', when: 3 },
  ],
});
const HISTORY = { 'a.sql': 'one', 'b.sql': 'two' };

test('DB-57 the journal ends at the named migration and keeps every other field', () => {
  const { text, tags } = cutJournal(JOURNAL, '0001_b');

  expect(tags).toStrictEqual(['0000_a', '0001_b']);
  expect(JSON.parse(text)).toStrictEqual({
    version: '7',
    entries: [
      { idx: 0, tag: '0000_a', when: 1 },
      { idx: 1, tag: '0001_b', when: 2 },
    ],
  });
});

test('DB-55 the whole history is the same named by its last migration or by none', () => {
  const named = cutJournal(JOURNAL, '0002_c');

  expect(cutJournal(JOURNAL)).toStrictEqual(named);
  expect(named.tags).toStrictEqual(['0000_a', '0001_b', '0002_c']);
});

test('DB-57 an unknown migration is refused by name', () => {
  const cutting = () => cutJournal(JOURNAL, '0001');

  expect(cutting).toThrow(new Error('The history has no migration 0001'));
});

test('DB-55 the template is named by the content alone', () => {
  const name = nameTemplate(HISTORY);

  expect(name).toMatch(/^test_template_[0-9a-f]{16}$/);
  expect(nameTemplate({ ...HISTORY })).toBe(name);
});

test.each([
  { change: 'changed text', other: { 'a.sql': 'one', 'b.sql': 'two!' } },
  { change: 'a removed file', other: { 'a.sql': 'one' } },
  {
    change: 'text moved into a name',
    other: { 'a.sql': 'oneb', '.sql': 'two' },
  },
  { change: 'swapped texts', other: { 'a.sql': 'two', 'b.sql': 'one' } },
])('DB-55 $change gives the template another name', ({ other }) => {
  const name = nameTemplate(HISTORY);

  const another = nameTemplate(other);

  expect(another).not.toBe(name);
});
