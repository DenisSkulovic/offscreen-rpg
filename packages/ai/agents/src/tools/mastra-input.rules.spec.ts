// Specification of the checked input and custody of one Mastra call (AGT-61, AGT-62).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'vitest';
import { z } from 'zod';
import { ctx } from '../../test/fixtures/invocation.js';
import { checkInput } from './mastra-input.rules.js';

const spec = {
  name: 'read_file',
  maxInputBytes: 64,
  tool: {
    inputSchema: z.object({
      path: z.string(),
      lines: z.boolean().default(true),
    }),
  },
};
const sha = (text: string) => createHash('sha256').update(text).digest('hex');
const check = (raw: unknown) => checkInput(spec, raw, ctx());

test('AGT-62 AGT-147 a checked input carries the effective input and custody over the canonical raw input', () => {
  const checked = check({ path: 'é' });
  assert.ok(!('outcome' in checked));
  assert.deepEqual(checked.effective, { path: 'é', lines: true });
  const intent = sha(
    '{"raw":{"path":"é"},"tool":"read_file","toolVersion":"@mastra/core@1.82.0"}',
  );
  assert.equal(checked.intentSha256, intent);
  assert.deepEqual(checked.custody(checked.effective), {
    rawInputSha256: sha('{"path":"é"}'),
    effectiveInput: { path: 'é', lines: true },
    toolVersion: '@mastra/core@1.82.0',
    intentSha256: intent,
  });
  const reordered = check({ lines: false, path: 'a' });
  const ordered = check({ path: 'a', lines: false });
  assert.ok(!('outcome' in reordered) && !('outcome' in ordered));
  assert.equal(reordered.intentSha256, ordered.intentSha256);
});

test('AGT-61 AGT-62 AGT-132 an undeclared key or a value the schema rejects is refused with custody and no effective input', () => {
  for (const [raw, detail] of [
    [{ extra: 1, path: 'a' }, 'unknown-key'],
    [{ path: 5 }, 'path:invalid_type'],
  ] as const) {
    const refused = check(raw);
    assert.ok('outcome' in refused);
    assert.deepEqual(refused.outcome, {
      kind: 'recoverable',
      code: 'invalid-input',
      detail,
    });
    assert.equal(refused.custody?.effectiveInput, null);
    assert.equal(refused.custody.rawInputSha256, sha(JSON.stringify(raw)));
  }
});

test('AGT-48 AGT-62 a call refused by the checks every tool makes has no custody', () => {
  for (const raw of [null, 'a', ['a'], { path: 'a'.repeat(100) }]) {
    const refused = check(raw);
    assert.ok('outcome' in refused, JSON.stringify(raw));
    assert.equal(refused.custody, undefined);
    assert.equal(refused.outcome.kind, 'recoverable');
  }
});
