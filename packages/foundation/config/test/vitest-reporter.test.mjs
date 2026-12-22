import assert from 'node:assert/strict';
import { test } from 'node:test';

const { default: UnitTestJudge } = await import(
  import.meta.resolve('@offscreen/config/unit-test/vitest-reporter')
);

/** A finished Vitest module that holds no case, in a project with this configuration. */
const moduleOf = (config) => ({
  moduleId: 'a.test.ts',
  project: { name: 'unit', config: { browser: {}, env: {}, ...config } },
  children: { allTests: () => [] },
  diagnostic: () => ({ duration: 0 }),
});

/** What the judge writes about one finished module; it sets the exit status exactly when it writes. */
function judged(t, config) {
  const written = [];
  t.mock.method(process.stderr, 'write', (text) => written.push(text));
  const before = process.exitCode;
  new UnitTestJudge().onTestRunEnd([moduleOf(config)]);
  const failed = process.exitCode === 1;
  process.exitCode = before;
  t.mock.restoreAll();
  assert.equal(failed, written.length > 0);
  return written.join('');
}

test('CFG-15 a project that runs in a real browser is refused', (t) => {
  assert.match(
    judged(t, { browser: { enabled: true } }),
    /unit: runs in a browser/u,
  );
  assert.equal(judged(t, {}), '');
});

test('CFG-16 a project that starts its workers without the guard is refused', (t) => {
  assert.match(
    judged(t, { env: { NODE_OPTIONS: '' } }),
    /unit: replaces NODE_OPTIONS/u,
  );
});
