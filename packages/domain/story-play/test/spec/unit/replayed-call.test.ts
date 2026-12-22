// Specification: a replayed call is answered from its record, without stored text where none was
// kept (SP-57); the next step is told the chosen option with its risk (SP-53).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { digestOf, encodeFull } from '@offscreen/text-versioning';
import { chosenOptionText } from '../../../src/step-context.js';
import { answerOf } from '../../../src/workspace/tool-results.js';

const row = (state: 'applied' | 'not_invoked' | 'unknown') => ({
  storyId: 'story',
  attemptId: 'attempt',
  effectKey: 'attempt:e0',
  tool: 'write_file',
  inputDigest: 'digest',
  state,
  resultTextId: null,
  createdAt: '2026-12-01T00:00:00Z',
});

it('SP-57: a call with no stored result is answered by its state alone', async () => {
  const scripted = scriptedDatabase(() => []);
  const answer = (state: Parameters<typeof row>[0]) =>
    answerOf(scripted.db, 'story', row(state));
  assert.deepEqual(await answer('unknown'), {
    kind: 'unknown',
    recoveryRef: 'attempt:e0',
  });
  assert.deepEqual(await answer('not_invoked'), {
    kind: 'cancelled',
    effect: 'none',
  });
  assert.deepEqual(await answer('applied'), { kind: 'ok', output: 'done' });
  assert.equal(scripted.statements.length, 0);
  await scripted.close();
});

it('SP-53: the chosen option is told with its risk, when it has one', () => {
  assert.equal(chosenOptionText({ label: 'Wait.' }), 'Wait.');
  assert.equal(
    chosenOptionText({ label: 'Wait.', risk: 'The tide.' }),
    'Wait. (risk: The tide.)',
  );
});

const TEXT_ID = '00000000-0000-4000-8000-000000000003';

/** A replayed row whose stored result is `stored`, or whose text is erased. */
async function replayed(
  stored: unknown,
  state: Parameters<typeof row>[0] = 'applied',
  erased = false,
) {
  const text = JSON.stringify(stored);
  const frame = await encodeFull(text);
  const scripted = scriptedDatabase(() => [
    {
      target: TEXT_ID,
      id: TEXT_ID,
      digest: digestOf(text),
      base_id: null,
      encoding: frame.encoding,
      payload: erased ? null : frame.payload,
      erased_at: erased ? '2026-01-01' : null,
    },
  ]);
  const outcome = await answerOf(scripted.db, 'story', {
    ...row(state),
    resultTextId: TEXT_ID,
  });
  await scripted.close();
  return outcome;
}

it('SP-57: a stored result is answered as it was, with a refusal’s named problems', async () => {
  const refused = { kind: 'recoverable', code: 'invalid-proposal' };
  assert.deepEqual(
    await replayed({ ...refused, detail: 'atHand: none' }, 'not_invoked'),
    { ...refused, detail: 'atHand: none' },
  );
  assert.deepEqual(await replayed(refused), refused);
  assert.deepEqual(await replayed({ kind: 'ok', output: 'Wrote.' }), {
    kind: 'ok',
    output: 'Wrote.',
  });
  const synthesized = { kind: 'ok', output: 'done' };
  assert.deepEqual(await replayed({ other: true }), synthesized);
  assert.deepEqual(await replayed(refused, 'applied', true), synthesized);
});
