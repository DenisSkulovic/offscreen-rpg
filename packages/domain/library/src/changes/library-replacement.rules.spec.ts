// Specification: the changes a replacement of all documents makes of the Library (LIB-52, LIB-54).
import { expect, test } from 'vitest';
import { resolveChanges } from './library-replacement.rules.js';

const live = new Map(
  ['kept.md', 'gone.md'].map((path) => [
    path,
    { documentId: path, versionId: path, digest: path },
  ]),
);
const publish = [{ path: 'kept.md', text: 'Fog.' }];

test('LIB-52 a replacement removes every live document that it does not publish', () => {
  const resolved = resolveChanges(
    { publish, remove: [], replaceAll: true },
    live,
  );

  expect(resolved).toStrictEqual({
    resolved: { publish, remove: ['gone.md'] },
    refused: [],
  });
});

test('LIB-54 other changes are taken as they are and refused nothing', () => {
  const changes = { publish, remove: ['gone.md'] };

  const resolved = resolveChanges(changes, live);

  expect(resolved).toStrictEqual({ resolved: changes, refused: undefined });
});
