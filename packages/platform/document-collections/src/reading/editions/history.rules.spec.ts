import { expect, test } from 'vitest';
import { isHistoryCursor, isReadableDocumentId } from './history.rules.js';

const ID = 'aaaaaaaa-5b7d-4e8a-9c3b-1d2e3f4a5b6c';

test.each([
  { cursor: undefined, valid: true },
  { cursor: 1, valid: true },
  { cursor: 0, valid: false },
  { cursor: -1, valid: false },
  { cursor: 1.5, valid: false },
  { cursor: Number.NaN, valid: false },
])(
  'DC-42 whether $cursor is a position in a history is $valid',
  ({ cursor, valid }) => {
    expect(isHistoryCursor(cursor)).toBe(valid);
  },
);

test.each([
  { name: 'a document', id: ID, excluded: [], readable: true },
  {
    name: 'an excluded document asked for in capitals',
    id: ID.toUpperCase(),
    excluded: [ID],
    readable: false,
  },
  {
    name: 'an id that is no UUID',
    id: 'not-a-uuid',
    excluded: [],
    readable: false,
  },
])('DC-58 whether $name is read is $readable', ({ id, excluded, readable }) => {
  expect(isReadableDocumentId(id, new Set(excluded))).toBe(readable);
});
