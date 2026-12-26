// Specification of the sentences a turn writes to the model (AGT-12, AGT-81, AGT-107, AGT-108, AGT-113).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  attemptsExceeded,
  finalInstructions,
  heldBack,
  severalSubmissions,
  tooManyCalls,
  toolReminder,
} from './turn-wording.rules.js';

test('AGT-107 AGT-108 a refused submission is told why', () => {
  assert.match(severalSubmissions(3), /one submission.*3; send one/);
  assert.match(
    heldBack(['read_doc (call 2: x)', 'grep (call 3: y)']),
    /did not succeed: read_doc \(call 2: x\), grep \(call 3: y\)\./,
  );
});

test('AGT-12 a batch over the per-step limit is told the limit and the count', () => {
  assert.match(tooManyCalls(5, 2), /at most 2 .*proposed 5; none ran/);
});

test('AGT-12 a batch past the attempt limit is told what is left and what was proposed', () => {
  assert.match(attemptsExceeded(3, 1), /^1 more tool call is left.*proposed 3/);
  assert.match(
    attemptsExceeded(3, 2),
    /^2 more tool calls are left.*proposed 3/,
  );
  assert.match(attemptsExceeded(1, 0), /^0 more tool calls are left/);
});

test('AGT-81 the reminder is a user message naming the submission tool', () => {
  const message = toolReminder('submit');
  assert.equal(message.role, 'user');
  assert.ok(typeof message.content === 'string');
  assert.match(message.content, /must call a tool.*call submit\./);
});

test('AGT-113 the final instructions keep the instructions and say only how to finish', () => {
  assert.equal(
    finalInstructions('Rules.', undefined),
    'Rules.\n\nProduce the final result now from the known work. Do not call tools.',
  );
  assert.equal(
    finalInstructions('Rules.', 'submit'),
    'Rules.\n\nSubmit the final result now from the known work by calling submit. Call no other tool.',
  );
});
