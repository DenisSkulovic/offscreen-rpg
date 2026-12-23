// Specification: the model calls of one turn: which is under way, why one failed, and what one threw
// (SP-46, SP-50, SP-69).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { ModelStepsState } from './model-steps.state.js';

it('SP-69 the current step is the number that ends the turn’s step name', () => {
  const steps = new ModelStepsState();
  steps.startStep('turns-of-s2:s12');
  assert.equal(steps.currentStep, 12);
});

it('SP-50 a turn whose calls threw nothing goes on, and what one threw is thrown again as it was', () => {
  const steps = new ModelStepsState();
  steps.rethrowCrash();
  // A thrown value that is no error, or nothing at all, is still an unknown outcome.
  steps.recordCrash(undefined);
  let thrown = false;
  try {
    steps.rethrowCrash();
  } catch (error) {
    thrown = error === undefined;
  }
  assert.equal(thrown, true);
});
