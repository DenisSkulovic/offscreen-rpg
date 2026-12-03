import assert from 'node:assert/strict';
import test from 'node:test';
import { validateProcessEnv } from '../dist/config.js';
import { Refusal, classify, createDiagnostics } from '../dist/diagnostics.js';

const CANARY = 'CANARY-sk-live-7f3a "}{\n$(rm -rf /)';

test('inactive scaffold accepts an empty environment', () => {
  assert.doesNotThrow(() => validateProcessEnv({}));
});

test('credential environment keys are refused without echoing values', () => {
  for (const key of ['OPENAI_API_KEY', 'ANTHROPIC_FOO', 'MY_SECRET', 'DB_PASSWORD', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'GITHUB_TOKEN']) {
    try {
      validateProcessEnv({ [key]: CANARY });
      assert.fail('expected refusal');
    } catch (error) {
      assert.ok(error instanceof Refusal);
      assert.equal(error.code, 'config-credential-refused');
      assert.ok(!error.message.includes(key));
    }
  }
});

test('diagnostics keep only allowlisted bounded fields; malicious canary never appears', () => {
  const lines = [];
  const diag = createDiagnostics({ write: (l) => lines.push(l), clock: () => 123456789012345678901n });
  diag.emit('failed', { code: CANARY, state: CANARY });
  diag.emit(CANARY, { code: classify(new Error(CANARY)) });
  const out = lines.join('');
  assert.ok(!out.includes('CANARY'), out);
  assert.ok(!out.includes('rm -rf'));
  for (const line of lines) {
    const parsed = JSON.parse(line);
    assert.match(parsed.generation, /^[0-9a-f-]{36}$/);
    assert.equal(parsed.ts, '123456789012345678901');
    assert.deepEqual(
      Object.keys(parsed).filter((k) => !['event', 'generation', 'ts', 'code', 'state'].includes(k)),
      [],
    );
  }
  assert.equal(lines.length, 2);
  assert.equal(classify(new Error(CANARY)), 'unclassified');
  assert.equal(classify(Object.assign(new Error('x'), { name: 'AbortError' })), 'aborted');
});