import { expect, test } from 'vitest';
import {
  toBasename,
  toFileEntries,
  toLogicalPath,
} from './file-entries.mapper.js';

const modifiedAt = '2026-01-01T00:00:00Z';
const rows = [
  { path: 'a.md', utf8Bytes: 1, modifiedAt },
  { path: 'notes/b.md', utf8Bytes: 2, modifiedAt },
  { path: 'notes/deep/c.txt', utf8Bytes: 3, modifiedAt },
];

const a = { name: 'a.md', type: 'file', size: 1 };
const notes = { name: 'notes', type: 'directory' };
const b = { name: 'notes/b.md', type: 'file', size: 2 };
const deep = { name: 'notes/deep', type: 'directory' };
const c = { name: 'notes/deep/c.txt', type: 'file', size: 3 };

test.each([
  { mount: '', logical: '' },
  { mount: '/', logical: '' },
  { mount: '.', logical: '' },
  { mount: '/./', logical: '' },
  { mount: '//', logical: '' },
  { mount: '/a/b.md/', logical: 'a/b.md' },
  { mount: '../etc/passwd', logical: undefined },
  { mount: '/a/../b', logical: undefined },
  { mount: 'a\\b', logical: undefined },
  { mount: 'C:\\x', logical: undefined },
  { mount: 'a\0b', logical: undefined },
])(
  'DC-61 DC-120 the path "$mount" of the view means the document path "$logical"',
  ({ mount, logical }) => {
    expect(toLogicalPath(mount)).toBe(logical);
  },
);

test.each([
  { path: '', name: '/' },
  { path: 'a/b.md', name: 'b.md' },
  { path: 'a', name: 'a' },
])('DC-60 the name of the path "$path" is "$name"', ({ path, name }) => {
  expect(toBasename(path)).toBe(name);
});

test.each([
  { name: 'the root', path: '', documents: rows, entries: [a, notes] },
  {
    name: 'a directory',
    path: 'notes',
    documents: rows.slice(1),
    entries: [
      { ...b, name: 'b.md' },
      { ...deep, name: 'deep' },
    ],
  },
])(
  'DC-60 DC-119 a listing of $name holds its immediate files and the directories of the document paths',
  ({ path, documents, entries }) => {
    expect(toFileEntries(documents, path)).toStrictEqual(entries);
  },
);

test.each([
  { name: 'whole', options: {}, entries: [a, notes, b, deep, c] },
  {
    name: 'one level deep',
    options: { maxDepth: 1 },
    entries: [a, notes, b, deep],
  },
  {
    name: 'by the extension .txt',
    options: { extension: '.txt' },
    entries: [notes, deep, c],
  },
  {
    name: 'by the extension txt',
    options: { extension: 'txt' },
    entries: [notes, deep, c],
  },
  {
    name: 'by a list of extensions',
    options: { extension: ['txt'] },
    entries: [notes, deep, c],
  },
])(
  'DC-60 DC-119 a recursive listing $name names relative paths and every directory',
  ({ options, entries }) => {
    expect(
      toFileEntries(rows, '', { recursive: true, ...options }),
    ).toStrictEqual(entries);
  },
);
