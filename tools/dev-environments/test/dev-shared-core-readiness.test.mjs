import assert from 'node:assert/strict';
import test from 'node:test';
import { runPlatformCommand } from '../../../infra/platform/common/commands.mjs';
import {
  adaptRunForPlatform,
  objectStoreReadinessFromNativeState,
} from '../src/application/dev-shared-core-readiness.mjs';

test('platform adapter preserves Helm stdin overlay and timeout at subprocess boundary', () => {
  const input = '{"metricsEnabled":false}\n';
  const run = adaptRunForPlatform(runPlatformCommand);
  const result = run(process.execPath, [
    '-e', 'process.stdout.write(require("node:fs").readFileSync(0))',
  ], { input, timeoutMs: 5000 });
  assert.equal(result.ok, true);
  assert.equal(result.stdout, input);
  assert.equal(result.timeoutMs, 5000);
});

test('platform adapter forwards exact options and refuses missing or timed-out commands', () => {
  const options = { input: '{"metricsEnabled":false}\n', timeoutMs: 1234 };
  for (const failure of [{ missing: true }, { timedOut: true }]) {
    const run = adaptRunForPlatform((command, args, received) => {
      assert.equal(command, 'helm');
      assert.deepEqual(args, ['template', '-f', '-']);
      assert.deepEqual(received, options);
      return { status: null, ...failure };
    });
    const result = run('helm', ['template', '-f', '-'], options);
    assert.equal(result.ok, false);
    for (const key of Object.keys(failure)) {
      assert.equal(result[key], true);
    }
  }
});

test('objectStoreReadinessFromNativeState admits only native-noop', () => {
  const cases = [
    ['native-noop', true],
    ['refused', false],
    ['absent', false],
    ['unknown', false],
  ];
  for (const [state, ok] of cases) {
    const result = objectStoreReadinessFromNativeState({
      state,
      reason: `${state} detail`,
    });
    assert.equal(result.ok, ok);
    assert.equal(result.detail, `${state} detail`);
  }
});
