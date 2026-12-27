// Specification: what a publication commits to the Library, how it classes what it created and what
// it refuses under the lock (SP-63, SP-81, SP-330). Every dependency outside the package is a stub.
import { assert, expect, test } from 'vitest';
import { checkProposal } from '../../schemas/proposal.rules.js';
import { LibraryCommitService } from './library-commit.service.js';
import { toLibraryChanges } from './proposal-change.mapper.js';
import { SubmissionCheckService } from './submission-check.service.js';
import {
  LIBRARY,
  proposal,
  sealedRow,
  stubbed,
  type Case,
} from '../../../test/fixtures/publication-stubs.js';

const HELD = '00000000-0000-4000-8000-0000000000b1';
const VERSION = '00000000-0000-4000-8000-0000000000b2';

/** A sealed proposal that publishes each path, read as the publication reads it. */
function publishing(...paths: string[]) {
  const checked = checkProposal({
    ...proposal,
    publish: paths.map((path) => ({
      file: path,
      path,
      // SP-63: one the Storyteller does not mark is spoiler-sensitive.
      ...(path !== 'unmarked.md' && { spoiler: path !== 'open.md' }),
    })),
  });
  assert(checked.ok, 'the proposal parses');
  return checked.proposal;
}

const changedDocument = (documentId: string, path: string) => ({
  documentId,
  path,
  kind: 'create' as const,
  versionId: `version of ${documentId}`,
  contentChanged: true,
});

function setup(given: Case = {}) {
  const parts = stubbed(given);
  const service = new LibraryCommitService(
    new SubmissionCheckService(
      parts.classes,
      parts.store,
      parts.workspace,
      parts.library,
      parts.managed,
      parts.access,
    ),
    parts.classes,
    parts.managed,
  );
  const commit = (published: ReturnType<typeof publishing>) =>
    parts.db.transaction((tx) =>
      service.commit(
        tx,
        sealedRow(),
        toLibraryChanges(
          published,
          new Map(published.publish.map(({ file }) => [file, 'Fog.'])),
        ),
      ),
    );
  return { commit, classed: parts.classed, committed: parts.committed };
}

test('SP-63 SP-81 the documents a publication created are classed, one it revised is not', async () => {
  const { commit, classed } = setup({
    live: new Map([
      ['held.md', { documentId: HELD, versionId: VERSION, digest: 'digest' }],
    ]),
    commit: {
      kind: 'committed',
      edition: 4,
      changed: [
        changedDocument('open', 'open.md'),
        changedDocument('secret', 'secret.md'),
        changedDocument('unmarked', 'unmarked.md'),
        changedDocument(HELD, 'held.md'),
      ],
      removed: [],
      replayed: false,
    },
  });

  const edition = await commit(
    publishing('open.md', 'secret.md', 'unmarked.md', 'held.md'),
  );

  expect(edition).toBe(4);
  expect(classed).toStrictEqual([
    { libraryId: LIBRARY, documentId: 'open', class: 'ordinary' },
    { libraryId: LIBRARY, documentId: 'secret', class: 'spoiler_sensitive' },
    { libraryId: LIBRARY, documentId: 'unmarked', class: 'spoiler_sensitive' },
  ]);
});

test('SP-81 a proposal that changes nothing keeps the edition the Library stands at', async () => {
  const { commit, classed } = setup({
    commit: { kind: 'no_op', replayed: false },
  });

  const edition = await commit(publishing());

  expect(edition).toBe(3);
  expect(classed).toStrictEqual([]);
});

test('SP-330 a publication past the spoiler bound, found under the lock, commits nothing', async () => {
  const { commit, committed, classed } = setup({ spoilers: 5000 });

  const refused = commit(publishing('secret.md'));

  await expect(refused).rejects.toThrow('invalid proposal: spoiler-limit');
  expect([...committed, ...classed]).toStrictEqual([]);
});

test('SP-81 a Library edition that was not committed classes nothing', async () => {
  const { commit, classed } = setup({
    commit: { kind: 'conflict', reason: 'base_edition' },
  });

  const refused = commit(publishing());

  await expect(refused).rejects.toThrow(
    'Library edition not committed: conflict',
  );
  expect(classed).toStrictEqual([]);
});

test('SP-81 a sealed change the Library refuses commits no edition', async () => {
  const { commit, committed, classed } = setup();

  const refused = commit(publishing('../outside.md'));

  await expect(refused).rejects.toThrow(/^proposal edition refused: /);
  expect([...committed, ...classed]).toStrictEqual([]);
});
