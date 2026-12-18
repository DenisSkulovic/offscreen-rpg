import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import {
  readArchiveDocument,
  readDocumentHistory,
} from '../../../src/legacy/reads/archive.js';
import { scriptedDatabase } from '@offscreen/db/testing';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
// Input is refused before any transaction opens (the db is never touched).
const { db: untouched } = scriptedDatabase(() => new Error('db touched'));
// The inputs below are deliberately invalid, so they reach the validating entry point untyped.
const readDocumentUntyped = (input: unknown): Promise<unknown> => {
  const result: unknown = Reflect.apply(readArchiveDocument, undefined, [
    untouched,
    { userId: 'u' },
    input,
  ]);
  return Promise.resolve(result);
};
const actor = { userId: 'u' };

test('no latest fallback and no spoiler parameter: a version is required and unknown keys are refused', async () => {
  await assert.rejects(
    readDocumentUntyped({
      storyId: id(1),
      publicationId: id(2),
      documentId: id(3),
    }),
  );
  await assert.rejects(
    readDocumentUntyped({
      storyId: id(1),
      publicationId: id(2),
      documentId: id(3),
      versionId: id(4),
      showSpoilers: true,
    }),
  );
  await assert.rejects(
    readDocumentHistory(untouched, actor, {
      storyId: id(1),
      publicationId: id(2),
      documentId: id(3),
      limit: 21,
    }),
  );
});

test('source: every read authorizes read capability before any row read; no working state is touched', () => {
  const src = readFileSync('src/legacy/reads/archive.ts', 'utf8');
  const code = src.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, '');
  assert.match(code, /capability: 'read'/);
  assert.doesNotMatch(code, /capability: 'play'/);
  // Each transaction body opens with the member check (including typed transaction callbacks).
  const bodies = code
    .split(/db\.transaction\(async\s*\(\s*tx\s*\)(?::[^=]+)?\s*=>\s*\{/)
    .slice(1);
  assert.equal(bodies.length, 4);
  for (const body of bodies) {
    assert.match(body.trimStart(), /^await authorizeRead\(tx,/);
  }
  // Published relations only; never the working, scratch, draft or receipt tables.
  assert.doesNotMatch(
    code,
    /storyPlayContent|storyRetainedDraft|storyPlayWorking|workspace\/|drafts\/|listDocumentHistory|readDocument\(|listDocuments\(/,
  );
  assert.match(code, /documentHistory\(db, scope/);
});

test('exports: archive reads and the verified opening, none of the publication internals', () => {
  const index = readFileSync('src/legacy/index.ts', 'utf8')
    .replace(/\/\/.*/g, '')
    .replace(
      "export { publishPreparedOpening } from './publication/prepared-opening.js';",
      '',
    );
  // Only exported names are judged: a module path may say `publication`. `export *` would hide names.
  assert.doesNotMatch(index, /export \*/);
  assert.doesNotMatch(
    index.replace(/from '[^']+'/g, ''),
    /publication|publish|commit|admit/i,
  );
  assert.match(index, /readArchiveDocument\b/);
});
