// Specification: what a command answers when its transaction ends otherwise than planned (SP-39).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { refuse } from '../../../src/refusal.mapper.js';
import { SpendingService } from '../../../src/spending/spending.service.js';
import { Refused } from '../../../src/story-play.errors.js';
import { configOver } from './illustration-config.js';

const spendingOver = ({ db, usage }: ReturnType<typeof configOver>['config']) =>
  new SpendingService(db, usage);

const failing = (error: Error) =>
  spendingOver(configOver(scriptedDatabase().db).config).inTransaction(() =>
    Promise.reject(error),
  );

it('SP-39 a refusal thrown inside the transaction is answered as its code', async () => {
  assert.deepEqual(await failing(new Refused(refuse('not_found'))), {
    refused: 'not_found',
  });
});

it('SP-39 an error that is no refusal is not answered as one', async () => {
  await assert.rejects(failing(new Error('a defect')), /a defect/);
});

it('SP-39 a transaction Usage refused and a lost commit are told apart', async () => {
  const done = () => Promise.resolve('done');
  for (const reason of ['busy', 'transaction_failed'] as const) {
    const { config, usage } = configOver(scriptedDatabase().db);
    usage.answer('financeTransaction', { status: 'denied', reason });
    await assert.rejects(spendingOver(config).inTransaction(done), {
      name: 'StoryPlayUnavailable',
      message: new RegExp(reason),
    });
  }
  const lost = Object.assign(new Error('driver'), {
    code: '08006',
    severity: 'ERROR',
  });
  const { config } = configOver(
    scriptedDatabase([{ statement: /^commit/i, answer: lost }]).db,
  );
  await assert.rejects(spendingOver(config).inTransaction(done), {
    name: 'StoryPlayOutcomeUnknown',
  });
});
