// Specification: what a turn did where no call is run: its opening, a change committed elsewhere and
// the calls that never ran (AGT-165, AGT-175). The repository is a stub.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ToolCallRepository } from './tool-call.repository.js';
import { digestCall } from './tool-call.rules.js';
import { TurnRecordService } from './turn-record.service.js';

const turn = { scopeId: 'scope', turnId: 'turn' };

function serviceOver() {
  const turns: unknown[] = [];
  const saved: unknown[] = [];
  const unrun: unknown[] = [];
  const records: Pick<ToolCallRepository, keyof ToolCallRepository> = {
    find: () => assert.fail('nothing is read'),
    listByTurn: () => assert.fail('nothing is read'),
    saveTurn: (_tx, opened) => Promise.resolve(void turns.push(opened)),
    save: (_tx, record) => Promise.resolve(void saved.push(record)),
    saveNotInvoked: (of, calls) =>
      Promise.resolve(void unrun.push([of, calls])),
    attachResult: () => assert.fail('no result is attached'),
  };
  return { service: new TurnRecordService(records), turns, saved, unrun };
}

/** A transaction of the caller's, which the service only hands on. */
const inTransaction = (work: (tx: Tx) => Promise<void>) =>
  scriptedDatabase().db.transaction(work);

it('AGT-165 a turn is opened in its scope, in the caller’s transaction', async () => {
  const { service, turns } = serviceOver();
  await inTransaction((tx) => service.open(tx, turn));
  assert.deepEqual(turns, [turn]);
});

it('AGT-165 a call whose change is committed elsewhere is recorded applied, without a result', async () => {
  const { service, saved } = serviceOver();
  const call = { effectKey: 'key', tool: 'write_file', inputDigest: 'digest' };
  await inTransaction((tx) =>
    service.recordApplied(tx, turn, { ...call, ...{ stepId: 'step' } }),
  );
  assert.deepEqual(saved, [
    { ...turn, ...call, state: 'applied', resultTextId: null },
  ]);
});

it('AGT-175 the calls that never ran are recorded with a digest and no input, and none records nothing', async () => {
  const { service, unrun } = serviceOver();
  const input = { say: 'a secret' };
  await service.recordNeverRun(turn, [
    { effectKey: 's1:c0', tool: 'echo', input },
  ]);
  await service.recordNeverRun(turn, []);
  const inputDigest = digestCall('echo', input);
  assert.deepEqual(unrun, [
    [turn, [{ effectKey: 's1:c0', tool: 'echo', inputDigest }]],
  ]);
});
