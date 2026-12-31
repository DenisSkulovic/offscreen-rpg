// Specification: the save of a start that names a starter (SP-443). The database cases are in
// test/integration/prepared-start.integration.ts.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { StoryStartService } from './story-start.service.js';

it('SP-443 SP-445 a start that names a starter takes no lock of Usage', async () => {
  const unasked = () => assert.fail('not reached');
  const starts = new StoryStartService(
    { inTransaction: unasked },
    { createInTransaction: unasked },
    { findPin: unasked },
    {
      openFirst: unasked,
      saveFirstSetup: unasked,
      findEarlierStart: unasked,
    },
    {
      inCommandTransaction: () =>
        Promise.resolve({ refused: 'starter_unavailable' }),
    },
    { find: () => undefined, publish: unasked },
  );
  assert.deepEqual(
    await starts.save(
      { userId: 'ada' },
      {
        clientKey: 'k',
        mode: 'scripted',
        prompt: 'A river.',
        starter: 'gone',
      },
    ),
    { refused: 'starter_unavailable' },
  );
});
