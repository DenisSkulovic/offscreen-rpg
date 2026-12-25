import type { ExpectedStatement } from '@offscreen/db/testing';

/** Three collections in the order of the catalogue. */
export const CATALOGUE = [
  {
    collectionId: '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c',
    edition: 2,
    title: 'Alpha',
  },
  {
    collectionId: '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d',
    edition: 0,
    title: 'Beta',
  },
  {
    collectionId: '55555555-5555-4555-8555-555555555555',
    edition: 1,
    title: 'Gamma',
  },
];

/** The one read of a catalogue page; `asked` is what the page asks for. */
export function catalogueRead(
  rows: readonly Record<string, unknown>[],
  ...asked: readonly unknown[]
): ExpectedStatement {
  return {
    statement: 'from "collection_grant"',
    values: asked,
    times: 1,
    answer: rows,
  };
}
