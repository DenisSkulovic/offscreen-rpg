import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test } from 'vitest';

import { TrialPreparationService } from './trial-preparation.service.js';

const MANIFEST = {
  key: 'novelist',
  sourceSequence: 1,
  name: 'The Novelist',
  description: 'Patient storytelling.',
  profileFile: 'PROFILE.md',
  profileByteLength: 9,
  profileBodySha256: 'a'.repeat(64),
  skills: [],
};
const PUBLISHED = {
  status: 'published',
  profileId: 'profile-1',
  revisionId: 'revision-1',
  sourceSequence: 1,
  manifestDigest: 'b'.repeat(64),
} as const;

interface Given {
  readonly published?:
    typeof PUBLISHED | { readonly status: 'refused'; readonly code: 'stale' };
}

/** The preparation over one Storyteller's files, with a ledger that is busy. */
function setup({ published = PUBLISHED }: Given = {}) {
  const publications: unknown[] = [];
  const { db } = scriptedDatabase([]);
  const notAsked = async () =>
    await Promise.reject(new Error('not expected: a busy ledger asks nothing'));
  const trialPreparationService = new TrialPreparationService(
    {
      readText: async (path) =>
        await Promise.resolve(
          path === 'storyteller/profiles/novelist/profile.json'
            ? JSON.stringify(MANIFEST)
            : `text of ${path}`,
        ),
    },
    {
      publish: async (_db, _context, profile) => {
        publications.push(profile);
        return await Promise.resolve(published);
      },
    },
    {
      finance: {
        financeTransaction: async () =>
          await Promise.resolve({ kind: 'refused', code: 'busy' }),
      },
      accounts: { createAccount: notAsked },
      limits: { setLimit: notAsked },
    },
  );
  return { trialPreparationService, publications, db };
}

test('EVL-60 a Storyteller that is not published is an error with its reason', async () => {
  const { trialPreparationService, publications, db } = setup({
    published: { status: 'refused', code: 'stale' },
  });

  const preparing = trialPreparationService.prepare(db, 'novelist');

  await expect(preparing).rejects.toThrow(
    'the Storyteller novelist: {"status":"refused","code":"stale"}',
  );
  expect(publications).toStrictEqual([
    {
      manifest: MANIFEST,
      body: 'text of storyteller/profiles/novelist/PROFILE.md',
      skills: [],
    },
  ]);
});

test('EVL-60 an allowance that is not given is an error with its reason', async () => {
  const { trialPreparationService, db } = setup();

  const preparing = trialPreparationService.prepare(db, 'novelist');

  await expect(preparing).rejects.toThrow(
    'the allowance: {"kind":"refused","code":"busy"}',
  );
});
