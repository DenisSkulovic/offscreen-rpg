// Specification: a replayed call is answered from its record, without stored text where none was
// kept (SP-57).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  createTextEncoding,
  calculateDigest,
} from '@offscreen/text-versioning';
import { answerOf } from '../../../src/workspace/tool-results.js';

const textEncoding = createTextEncoding();

const row = (state: 'applied' | 'not_invoked' | 'unknown') => ({
  storyId: 'story',
  attemptId: 'attempt',
  effectKey: 'attempt:e0',
  tool: 'write_file',
  inputDigest: 'digest',
  state,
  resultTextId: null,
  createdAt: '2026-12-01T00:00:00Z',
  sequence: 1,
});

it('SP-57: a call with no stored result is answered by its state alone', async () => {
  const scripted = scriptedDatabase();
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
});

const TEXT_ID = '00000000-0000-4000-8000-000000000003';

/** A replayed row whose stored result is `stored`, or whose text is erased. */
async function replayed(
  stored: unknown,
  state: Parameters<typeof row>[0] = 'applied',
  erased = false,
) {
  const text = JSON.stringify(stored);
  const frame = await textEncoding.encodeFull(text);
  const scripted = scriptedDatabase([
    {
      statement: 'with recursive c(',
      values: ['story', [TEXT_ID]],
      answer: [
        {
          target: TEXT_ID,
          id: TEXT_ID,
          digest: calculateDigest(text),
          base_id: null,
          encoding: frame.encoding,
          payload: erased ? null : frame.payload,
          erased_at: erased ? '2026-01-01' : null,
        },
      ],
    },
  ]);
  const outcome = await answerOf(scripted.db, 'story', {
    ...row(state),
    resultTextId: TEXT_ID,
  });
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
