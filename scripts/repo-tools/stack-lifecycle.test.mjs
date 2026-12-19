import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
  readInfraPinFiles,
} from './stack-pins.mjs';
import {
  assertReleaseDownAllowlist,
  buildStackPlan,
} from './stack-lifecycle.mjs';

const entry = (kind = 'Job') => ({ namespace: 'ns', kind, name: 'n' });
const eleven = (e = entry()) => Array.from({ length: 11 }, () => e);

test('the allowlist guard names each violation', () => {
  assert.doesNotThrow(() => assertReleaseDownAllowlist(eleven()));
  assert.throws(() => assertReleaseDownAllowlist({}), /must be an array/);
  assert.throws(() => assertReleaseDownAllowlist([]), /exactly 11/);
  assert.throws(
    () => assertReleaseDownAllowlist(eleven(null)),
    /must be an object/,
  );
  assert.throws(
    () => assertReleaseDownAllowlist(eleven({ ...entry(), namespace: '' })),
    /namespace/,
  );
  assert.throws(
    () => assertReleaseDownAllowlist(eleven({ ...entry(), name: '' })),
    /name must be/,
  );
  assert.throws(
    () => assertReleaseDownAllowlist(eleven(entry('Namespace'))),
    /forbids kind Namespace/,
  );
});

test('retired and unknown commands are refused without commands', () => {
  for (const command of ['up', 'reset']) {
    const plan = buildStackPlan({ command, probes: {}, observation: {} });
    assert.deepEqual([plan.ok, plan.exitCode, plan.commands], [false, 2, []]);
    assert.match(plan.messages[0], /retired/);
  }
  const unknown = buildStackPlan({ command: 'x', probes: {}, observation: {} });
  assert.match(unknown.messages[0], /Unknown stack lifecycle command: x/);
});

test('down is refused when preflight fails and deletes only the allowlist otherwise', () => {
  const refused = buildStackPlan({
    command: 'down',
    probes: {},
    observation: {},
  });
  assert.deepEqual(
    [refused.ok, refused.exitCode, refused.commands],
    [false, 1, []],
  );
  assert.ok(refused.messages.length > 0);

  const probes = {
    commandsPresent: { docker: true, kind: true, kubectl: true },
    dockerDaemonOk: true,
    currentContext: CONTEXT_NAME,
    ownedClusterExists: true,
    memAvailableKib: MIN_MEM_AVAILABLE_KIB,
    apiPort: { occupied: true, ownedByCluster: true },
    ...readInfraPinFiles(),
  };
  const plan = buildStackPlan({ command: 'down', probes, observation: {} });
  assert.equal(plan.ok, true);
  assert.equal(plan.commands.length, 11);
  for (const cmd of plan.commands) {
    assert.deepEqual(cmd.slice(0, 3), ['kubectl', '--context', CONTEXT_NAME]);
    assert.equal(cmd[5], 'delete');
    assert.equal(cmd.at(-1), '--ignore-not-found=true');
  }
});
