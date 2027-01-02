// Specification: the record of one call, written once and compared before a send (MEX-2, MEX-3,
// MEX-60, MEX-74, MEX-206, MEX-221 to MEX-223). Its repository runs for real over a scripted
// database; the whole call is in `../model-call.service.spec.ts`. Provider-free.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  LATER,
  RECORDED_INPUTS,
  RESULT_TEXT,
  callRow,
  scenario,
  type Options,
} from '../../test/fixtures/call-world.js';
import { callParts } from '../../test/fixtures/call-parts.js';
import { CallRecordService } from './call-record.service.js';
import { ScopeMismatch } from './model-call.errors.js';

const OTHER_SCOPE = '00000000-0000-4000-8000-0000000000b2';

async function recordOf(options: Options = {}) {
  const s = await scenario(options);
  const { rows, texts, log } = callParts(s.deps);
  return { ...s, record: new CallRecordService(s.deps.db, rows, texts, log) };
}

describe('writing the record', () => {
  it('MEX-2 MEX-221 MEX-222 a call is stored under its scope lock with its input, its deadline and what it is sent with', async () => {
    const { record, input, events } = await recordOf();

    const row = await record.write(input, RECORDED_INPUTS);

    assert.ok(typeof row === 'object');
    assert.deepEqual(events, ['scope-lock', 'insert model_call']);
    assert.deepEqual(row.inputs, RECORDED_INPUTS);
    assert.equal(row.deadline, LATER.toISOString());
  });

  it('MEX-60 in an erased scope nothing is stored and the call is cancelled', async () => {
    const { record, input, world } = await recordOf({
      world: { erased: true },
    });

    assert.equal(await record.write(input, RECORDED_INPUTS), 'cancelled');
    assert.equal(world.row, undefined);
  });

  it('MEX-3 a call of an operation bound to another scope is an error before the record is read', async () => {
    const { record, input, statements } = await recordOf({
      world: { bound: OTHER_SCOPE },
    });

    await assert.rejects(record.find(input), ScopeMismatch);
    assert.equal(statements.length, 1);
  });
});

describe('comparing it before a send', () => {
  it('MEX-206 what the call recorded may be sent; another wording is refused and logged without content', async () => {
    const { record, input, log } = await recordOf();

    const same = await record.allows(input, callRow(), RECORDED_INPUTS);
    const other = await record.allows(input, callRow(), {
      ...RECORDED_INPUTS,
      instructions: { fixed: 'fixed-2' },
    });

    assert.deepEqual([same, other], [true, false]);
    assert.equal(log.error.mock.calls.length + log.warn.mock.calls.length, 1);
    assert.doesNotMatch(
      JSON.stringify([log.error.mock.calls, log.warn.mock.calls]),
      /fixed-|Be brief/,
    );
  });
});

describe('reading its result', () => {
  it('MEX-74 a stored result is read in the scope of the call, and a call without one has none', async () => {
    const { record, input } = await recordOf({
      world: { resultText: { text: 'kept' } },
    });
    const accepted = callRow({ state: 'accepted', resultTextId: RESULT_TEXT });

    assert.equal(await record.readResult(input, accepted), 'kept');
    assert.equal(await record.readResult(input, callRow()), undefined);
  });
});
