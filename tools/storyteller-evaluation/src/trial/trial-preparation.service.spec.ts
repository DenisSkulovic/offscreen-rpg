import { scriptedDatabase } from '@offscreen/db/testing';
import type {
  AdministrationServices,
  SetLimitInput,
} from '@offscreen/usage/administration';
import { fakeUsage } from '@offscreen/usage/testing';
import { expect, test } from 'vitest';

import { PERSON } from './trial.types.js';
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

type Accounts = AdministrationServices['accounts'];
type Limits = AdministrationServices['limits'];

const REFUSED = { kind: 'refused', code: 'busy' } as const;

interface Given {
  readonly published?:
    typeof PUBLISHED | { readonly status: 'refused'; readonly code: 'stale' };
  readonly isBusy?: boolean;
  readonly account?: Awaited<ReturnType<Accounts['createAccount']>>;
  readonly limit?: Awaited<ReturnType<Limits['setLimit']>>;
}

/** The preparation over one Storyteller's files, and what it asked of the ledger. */
function setup({
  published = PUBLISHED,
  isBusy = false,
  account = { kind: 'account', accountId: 'account-1' },
  limit = { kind: 'set', version: 1 },
}: Given = {}) {
  const publications: unknown[] = [];
  const payers: string[] = [];
  const limits: SetLimitInput[] = [];
  const { db } = scriptedDatabase([]);
  const ledger = fakeUsage();
  if (isBusy) {
    ledger.answer('financeTransaction', REFUSED);
  }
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
      finance: ledger.services.finance,
      accounts: {
        createAccount: async (_tx, _lock, userId) => {
          payers.push(userId);
          return await Promise.resolve(account);
        },
      },
      limits: {
        setLimit: async (_tx, _lock, input) => {
          limits.push(input);
          return await Promise.resolve(limit);
        },
      },
    },
  );
  return { trialPreparationService, publications, payers, limits, db };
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
  const { trialPreparationService, db } = setup({ isBusy: true });

  const preparing = trialPreparationService.prepare(db, 'novelist');

  await expect(preparing).rejects.toThrow(
    'the allowance: {"kind":"refused","code":"busy"}',
  );
});

test('EVL-60 the person of a trial gets an account and an allowance of invented money alone', async () => {
  const { trialPreparationService, payers, limits, db } = setup();

  const profileId = await trialPreparationService.prepare(db, 'novelist');

  expect(profileId).toBe('profile-1');
  expect(payers).toStrictEqual([PERSON.userId]);
  expect(
    limits.map(({ mode, accountId, window, amountMicrousd }) => ({
      mode,
      accountId,
      window,
      amountMicrousd,
    })),
  ).toStrictEqual(
    [
      { accountId: null, window: 'lifetime' },
      { accountId: null, window: 'day' },
      { accountId: 'account-1', window: 'lifetime' },
    ].map((limit) => ({
      mode: 'scripted',
      ...limit,
      amountMicrousd: 1_000_000_000n,
    })),
  );
});

test.each([
  {
    refusal: 'an account',
    given: { account: REFUSED },
    reason: 'the account: busy',
  },
  {
    refusal: 'a limit',
    given: { limit: REFUSED },
    reason: 'a limit: refused',
  },
])(
  'EVL-60 $refusal that is refused is an error with its reason',
  async ({ given, reason }) => {
    const { trialPreparationService, db } = setup(given);

    const preparing = trialPreparationService.prepare(db, 'novelist');

    await expect(preparing).rejects.toThrow(reason);
  },
);
