// Specification: what a publication knows of the story's Library before it changes it: every live
// document, however many pages it takes (SP-62), and whether it may hold another spoiler (SP-96).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { spoilerProblems } from '../../../src/publication/proposal-problems.js';
import { liveDocuments } from '../../../src/publication/publish-proposal.js';
import { SPOILER_DOCUMENT_LIMIT } from '../../../src/schemas/proposal.js';

const LIBRARY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
/** The most documents one page of a collection holds. */
const PAGE = 100;

const pathOf = (n: number) => `notes/${String(n).padStart(4, '0')}.md`;
const documentRow = (n: number) => ({
  documentId: `document-${String(n)}`,
  versionId: `version-${String(n)}`,
  path: pathOf(n),
  title: 'Note',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 4,
  digest: `digest-${String(n)}`,
});
const documents = (from: number, count: number) =>
  Array.from({ length: count }, (_, i) => documentRow(from + i));

const edition = (exists: boolean): ExpectedStatement => ({
  statement: 'from "collection_edition"',
  values: [LIBRARY, 3],
  answer: exists ? [{ edition: 3 }] : [],
});

const read = (script: ExpectedStatement[]) =>
  scriptedDatabase(script).db.transaction((tx) =>
    liveDocuments(tx, LIBRARY, 3),
  );

it('SP-62 the documents of every page are known, each once, by path', async () => {
  const live = await read([
    edition(true),
    {
      statement: /"path" > \$\d+/,
      values: [LIBRARY, pathOf(PAGE - 1)],
      answer: documents(PAGE, 2),
    },
    {
      statement: 'from "collection_document_version"',
      values: [LIBRARY],
      times: 1,
      answer: documents(0, PAGE + 1),
    },
  ]);
  assert.equal(live.size, PAGE + 2);
  assert.deepEqual(live.get(pathOf(PAGE + 1)), {
    documentId: `document-${String(PAGE + 1)}`,
    versionId: `version-${String(PAGE + 1)}`,
    digest: `digest-${String(PAGE + 1)}`,
  });
});

it('SP-62 a Library whose edition is gone is an error, never an empty Library', async () => {
  await assert.rejects(read([edition(false)]), /Library edition is missing/);
});

it('SP-96 a new spoiler beyond the lifetime limit is refused; a revision and an ordinary document are not', () => {
  const problems = (path: string, spoiler: boolean) =>
    spoilerProblems(
      SPOILER_DOCUMENT_LIMIT,
      {
        passage: { text: 'The tide went out.' },
        options: [],
        publish: [{ file: 'a.md', path, spoiler }],
        remove: [],
        atHand: [],
      },
      new Map([
        ['known.md', { documentId: 'd', versionId: 'v', digest: 'digest' }],
      ]),
    );
  assert.match(problems('new.md', true)[0] ?? '', /^spoiler-limit/);
  assert.deepEqual(problems('known.md', true), []);
  assert.deepEqual(problems('new.md', false), []);
});
