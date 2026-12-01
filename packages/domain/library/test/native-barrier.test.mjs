import assert from 'node:assert/strict';
import { test } from 'node:test';
import { DatabaseTransactionError } from '@offscreen/db';
import { runFixtureInvocation, wrapDatabase } from '../test-dist/fixtures/composition.js';
import { createFiniteBarrierController, FixtureBarrierError } from '../test-dist/fixtures/fault-controller.js';

const policy = { name: 'fixture.barrier' };
const create = (edge, action = 'pause') => createFiniteBarrierController({
  scenarioId: 'target', policyName: policy.name, ordinal: 0, edge, action,
});
function recordingDatabase(events) {
  return {
    db: {}, withClient() {}, checkConnection() {}, telemetrySnapshot() {}, close() {},
    async transaction(_policy, body) {
      events.push('begin');
      const value = await body({});
      events.push('commit');
      return value;
    },
  };
}
function invoke(db, events) {
  return db.transaction(policy, async () => {
    events.push('body');
    return 17;
  });
}

test('before pause does not begin a transaction until release; after-commit edge passes', async () => {
  const events = [];
  const controller = create('before');
  const wrapped = wrapDatabase(recordingDatabase(events), controller);
  const operation = runFixtureInvocation('target', () => invoke(wrapped, events));
  await controller.arrived;
  assert.deepEqual(events, []);
  controller.release();
  assert.equal(await operation, 17);
  controller.assertTriggered();
  assert.deepEqual(events, ['begin', 'body', 'commit']);
});

test('after-commit pause sees the commit but does not release the caller early', async () => {
  const events = [];
  const controller = create('after-commit');
  const wrapped = wrapDatabase(recordingDatabase(events), controller);
  let returned = false;
  const operation = runFixtureInvocation('target', () => invoke(wrapped, events)).then((value) => {
    returned = true;
    return value;
  });
  await controller.arrived;
  assert.deepEqual(events, ['begin', 'body', 'commit']);
  assert.equal(returned, false);
  controller.release();
  assert.equal(await operation, 17);
  controller.assertTriggered();
});

test('suppressed acknowledgement follows the recording transaction commit', async () => {
  const events = [];
  const controller = create('after-commit', 'suppress-ack');
  const wrapped = wrapDatabase(recordingDatabase(events), controller);
  await assert.rejects(runFixtureInvocation('target', () => invoke(wrapped, events)),
    (error) => error instanceof DatabaseTransactionError && error.category === 'commit-unknown');
  await controller.arrived;
  controller.assertTriggered();
  assert.deepEqual(events, ['begin', 'body', 'commit']);
});

test('untagged and foreign transactions cannot consume the selected fault', async () => {
  const events = [];
  const controller = create('before');
  const wrapped = wrapDatabase(recordingDatabase(events), controller);
  assert.equal(await invoke(wrapped, events), 17);
  assert.equal(await runFixtureInvocation('foreign', () => invoke(wrapped, events)), 17);
  assert.throws(() => controller.release(), /released before arrival/);
  const operation = runFixtureInvocation('target', () => invoke(wrapped, events));
  await controller.arrived;
  assert.equal(events.length, 6);
  controller.release();
  assert.equal(await operation, 17);
});

test('missing or out-of-order barriers are failures, never successful arrival', async () => {
  const missing = create('before');
  assert.throws(() => missing.assertTriggered(), /was not reached/);
  await assert.rejects(missing.arrived, FixtureBarrierError);
  const wrong = create('after-commit');
  await assert.rejects(wrong.awaitGate({ ...wrong.spec, edge: 'after-commit' }), /commit before transaction start/);
  await assert.rejects(wrong.arrived, FixtureBarrierError);
  assert.throws(() => create('before', 'suppress-ack'), FixtureBarrierError);
});
