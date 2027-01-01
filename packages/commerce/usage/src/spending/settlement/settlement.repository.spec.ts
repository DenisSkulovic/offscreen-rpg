import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import { expect, test } from 'vitest';
import { ATTEMPT, ROUTE } from '../../../test/fixtures/scripted-ledger.js';
import {
  makeEffectLock,
  makeEffectRead,
} from '../../../test/fixtures/settlement-statements.js';
import { SettlementRepository } from './settlement.repository.js';

function setup(script: readonly ExpectedStatement[]) {
  const { db } = scriptedDatabase(script);
  const settlements = new SettlementRepository();
  return {
    askClaimed: async (held: string | null) =>
      await db.transaction((tx) =>
        settlements.isEffectClaimed(
          tx,
          { id: ATTEMPT, provider: ROUTE.provider, effectId: held },
          'gen-1',
        ),
      ),
  };
}

test('USG-312 an identity that another transaction is recording counts as claimed, and no holder of it is read', async () => {
  const { askClaimed } = setup([makeEffectLock('recording')]);

  expect(await askClaimed(null)).toBe(true);
});

test.each(['free', 'claimed'] as const)(
  'USG-26 USG-312 an identity that nobody is recording is looked up after its lock: %s',
  async (effect) => {
    const { askClaimed } = setup([
      makeEffectLock('free'),
      makeEffectRead(effect),
    ]);

    expect(await askClaimed('gen-0')).toBe(effect === 'claimed');
  },
);

test('USG-312 an attempt that holds the identity takes no lock of it, so another’s try cannot take it away', async () => {
  const { askClaimed } = setup([makeEffectRead('free')]);

  expect(await askClaimed('gen-1')).toBe(false);
});
