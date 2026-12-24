import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cutJournal, nameTemplate } from './migration-history.rules.js';

const JOURNAL = JSON.stringify({
  version: '7',
  entries: [
    { idx: 0, tag: '0000_a', when: 1 },
    { idx: 1, tag: '0001_b', when: 2 },
    { idx: 2, tag: '0002_c', when: 3 },
  ],
});

test('DB-57 the journal ends at the named migration and keeps every other field', () => {
  const { text, tags } = cutJournal(JOURNAL, '0001_b');
  assert.deepEqual(tags, ['0000_a', '0001_b']);
  assert.deepEqual(JSON.parse(text), {
    version: '7',
    entries: [
      { idx: 0, tag: '0000_a', when: 1 },
      { idx: 1, tag: '0001_b', when: 2 },
    ],
  });
});

test('DB-55 the whole history is the same named by its last migration or by none', () => {
  assert.deepEqual(cutJournal(JOURNAL), cutJournal(JOURNAL, '0002_c'));
  assert.deepEqual(cutJournal(JOURNAL).tags, ['0000_a', '0001_b', '0002_c']);
});

test('DB-57 an unknown migration is refused by name', () => {
  assert.throws(() => cutJournal(JOURNAL, '0001'), /no migration 0001/);
});

test('DB-55 the template is named by the content: any changed, added or moved text gives another name', () => {
  const name = nameTemplate({ 'a.sql': 'one', 'b.sql': 'two' });
  assert.match(name, /^test_template_[0-9a-f]{16}$/);
  assert.equal(nameTemplate({ 'a.sql': 'one', 'b.sql': 'two' }), name);
  for (const other of [
    { 'a.sql': 'one', 'b.sql': 'two!' },
    { 'a.sql': 'one' },
    { 'a.sql': 'oneb', '.sql': 'two' },
    { 'a.sql': 'two', 'b.sql': 'one' },
  ]) {
    assert.notEqual(nameTemplate(other), name);
  }
});
