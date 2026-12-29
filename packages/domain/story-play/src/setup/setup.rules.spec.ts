// Specification: what each command before the story begins may do, and when a decision is open
// (SP-364 to SP-369, SP-379).
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  decideAnotherSetup,
  decideFirstPassage,
  decideKeep,
  decidePromptChange,
  isDecisionOpen,
} from './setup.rules.js';

const outOfDate = { kind: 'refused', refused: 'out_of_date' };
const beingWritten = { kind: 'refused', refused: 'being_written' };
const open = { begun: false, beingWritten: false };

it('SP-366 a decision is open while the prompt differs from the one written for and the one kept for', () => {
  const as = (prompt: string) => ({ revision: 1, prompt });
  const told = (current: string, kept?: string) =>
    isDecisionOpen({
      current: as(current),
      written: as('A'),
      ...(kept && { kept: as(kept) }),
    });
  assert.deepEqual(
    [told('A'), told('B'), told('B', 'B'), told('C', 'B'), told('A', 'B')],
    [false, true, false, true, false],
  );
  assert.equal(isDecisionOpen({ current: as('A') }), false);
});

describe('the commands before the story begins', () => {
  it('SP-364 SP-369 SP-379 another setup: repeated, then out of date, then being written', () => {
    const latest = { named: 1, successor: undefined, revision: 2, current: 2 };
    assert.deepEqual(decideAnotherSetup({ ...open, ...latest }), {
      kind: 'admit',
    });
    assert.deepEqual(
      decideAnotherSetup({
        begun: true,
        beingWritten: true,
        named: 1,
        successor: 'step-2',
        // The prompt has another revision since the command was accepted.
        revision: 1,
        current: 2,
      }),
      { kind: 'repeated', stepId: 'step-2' },
    );
    for (const facts of [
      { ...latest, begun: true, beingWritten: true },
      { ...latest, ...open, named: undefined },
      // The page showed an older Story Prompt, while a setup is written too.
      { ...latest, ...open, revision: 1 },
      { ...latest, ...open, revision: 1, beingWritten: true },
    ]) {
      assert.deepEqual(decideAnotherSetup(facts), outOfDate);
    }
    assert.deepEqual(
      decideAnotherSetup({ ...latest, begun: false, beingWritten: true }),
      beingWritten,
    );
  });

  it('SP-365 SP-369 SP-379 another prompt: the current text first, then out of date, then being written', () => {
    const next = { ...open, same: false, named: 2, current: 2 };
    assert.deepEqual(decidePromptChange(next), { kind: 'save' });
    assert.deepEqual(
      decidePromptChange({
        same: true,
        named: 1,
        current: 2,
        begun: true,
        beingWritten: true,
      }),
      { kind: 'repeated' },
    );
    assert.deepEqual(
      decidePromptChange({ ...next, begun: true, beingWritten: true }),
      outOfDate,
    );
    assert.deepEqual(
      decidePromptChange({ ...next, named: 1, beingWritten: true }),
      outOfDate,
    );
    assert.deepEqual(
      decidePromptChange({ ...next, beingWritten: true }),
      beingWritten,
    );
  });

  it('SP-367 SP-369 SP-379 keeping: kept already, then out of date, then being written, and only an open decision is closed', () => {
    const next = {
      ...open,
      setup: 1,
      revision: 2,
      keptFor: null,
      latest: 1,
      current: 2,
      decisionOpen: true,
    };
    assert.deepEqual(decideKeep(next), { kind: 'keep' });
    assert.deepEqual(decideKeep({ ...next, decisionOpen: false }), {
      kind: 'kept',
    });
    assert.deepEqual(
      decideKeep({ ...next, keptFor: 2, latest: 2, begun: true }),
      { kind: 'kept' },
    );
    for (const stale of [
      { begun: true },
      { latest: 2 },
      { latest: undefined },
      { current: 3 },
    ]) {
      assert.deepEqual(
        decideKeep({ ...next, beingWritten: true, ...stale }),
        outOfDate,
      );
    }
    assert.deepEqual(decideKeep({ ...next, beingWritten: true }), beingWritten);
  });

  it('SP-368 SP-369 SP-379 the first passage: the opening made, then out of date, being written, decision open', () => {
    const next = {
      ...open,
      opening: undefined,
      setup: 1,
      latest: 1,
      revision: 2,
      current: 2,
      decisionOpen: false,
    };
    assert.deepEqual(decideFirstPassage(next), { kind: 'admit' });
    const accepted = { ...next, opening: 'step', revision: 1 };
    assert.deepEqual(decideFirstPassage(accepted), {
      kind: 'repeated',
      stepId: 'step',
    });
    for (const stale of [
      { opening: 'step', latest: 2 },
      { latest: 2 },
      { latest: undefined },
      // The page showed an older Story Prompt.
      { revision: 1 },
    ]) {
      assert.deepEqual(
        decideFirstPassage({
          ...next,
          beingWritten: true,
          decisionOpen: true,
          ...stale,
        }),
        outOfDate,
      );
    }
    assert.deepEqual(
      decideFirstPassage({ ...next, beingWritten: true, decisionOpen: true }),
      beingWritten,
    );
    assert.deepEqual(decideFirstPassage({ ...next, decisionOpen: true }), {
      kind: 'refused',
      refused: 'decision_open',
    });
  });
});
