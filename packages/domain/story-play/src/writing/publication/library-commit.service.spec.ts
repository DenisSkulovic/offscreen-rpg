// Specification: what a publication commits to the Library and which edition it answers (SP-81,
// SP-296). Every dependency outside the package is a stub.
import { assert, expect, test } from 'vitest';
import { checkProposal } from '../../schemas/proposal.rules.js';
import { LibraryCommitService } from './library-commit.service.js';
import { toLibraryChanges } from './proposal-change.mapper.js';
import { SubmissionCheckService } from './submission-check.service.js';
import {
  proposal,
  sealedRow,
  stubbed,
  type Case,
} from '../../../test/fixtures/publication-stubs.js';

/** A sealed proposal that publishes each path, read as the publication reads it. */
function publishing(...paths: string[]) {
  const checked = checkProposal({
    ...proposal,
    publish: paths.map((path) => ({ file: path, path })),
  });
  assert(checked.ok, 'the proposal parses');
  return checked.proposal;
}

function setup(given: Case = {}) {
  const parts = stubbed(given);
  const service = new LibraryCommitService(
    new SubmissionCheckService(
      parts.store,
      parts.workspace,
      parts.library,
      parts.managed,
      parts.access,
    ),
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
  return { commit, committed: parts.committed };
}

test('SP-81 the changes of a proposal are committed as one edition, which is answered', async () => {
  const { commit, committed } = setup({
    commit: {
      kind: 'committed',
      edition: 4,
      changed: [],
      removed: [],
      replayed: false,
    },
  });

  const edition = await commit(publishing('open.md', 'plan.md'));

  expect(edition).toBe(4);
  expect(committed).toHaveLength(1);
});

test('SP-296 a proposal that changes nothing keeps the edition the Library stands at', async () => {
  const { commit } = setup({ commit: { kind: 'no_op', replayed: false } });

  const edition = await commit(publishing());

  expect(edition).toBe(3);
});

test('SP-81 a Library edition that was not committed is an error', async () => {
  const { commit } = setup({
    commit: { kind: 'conflict', reason: 'base_edition' },
  });

  const refused = commit(publishing());

  await expect(refused).rejects.toThrow(
    'Library edition not committed: conflict',
  );
});

test('SP-81 a sealed change the Library refuses commits no edition', async () => {
  const { commit, committed } = setup();

  const refused = commit(publishing('../outside.md'));

  await expect(refused).rejects.toThrow(/^proposal edition refused: /);
  expect(committed).toStrictEqual([]);
});
