// Specification: what a case tells the fake Usage to answer, and the check that each was asked for.
import { expect, test } from 'vitest';
import { refused } from '../transaction/refusal.rules.js';
import { ToldAnswers } from './told-answers.state.js';

const ASK = {
  attemptId: '00000000-0000-4000-8000-0000000000a1',
  execution: 'exec-1',
};
const CLOSED = refused('operation_closed');
const MISSING = refused('payer_missing');

test('USG-236 a told answer applies as often as it was told to, then the one told after it, and one without a number from then on', () => {
  const answers = new ToldAnswers();
  answers.tell('lockPayer', MISSING, 2);
  answers.tell('lockPayer', refused('invalid_input'));

  const taken = Array.from({ length: 4 }, () =>
    answers.take('lockPayer', 'user-1'),
  );

  expect(taken).toStrictEqual([
    MISSING,
    MISSING,
    refused('invalid_input'),
    refused('invalid_input'),
  ]);
});

test('USG-236 an operation nothing was told about has no told answer', () => {
  const answers = new ToldAnswers();
  answers.tell('lockPayer', MISSING);

  const taken = answers.take('authorizeAttempt', ASK);

  expect(taken).toBeUndefined();
});

test('USG-237 every call is kept in order with its input, and by its name', () => {
  const answers = new ToldAnswers();

  answers.take('lockPayer', 'user-1');
  answers.take('authorizeAttempt', ASK);
  answers.take('lockPayer', 'user-2');

  expect(answers.calls).toStrictEqual([
    { name: 'lockPayer', input: 'user-1' },
    { name: 'authorizeAttempt', input: ASK },
    { name: 'lockPayer', input: 'user-2' },
  ]);
  expect(answers.listInputs('lockPayer')).toStrictEqual(['user-1', 'user-2']);
  expect(answers.listInputs('settleAttempt')).toStrictEqual([]);
});

test('USG-238 an answer nobody asked for, or asked for too seldom, fails the check and is named', () => {
  const answers = new ToldAnswers();
  answers.tell('lockPayer', MISSING);
  answers.tell('authorizeAttempt', CLOSED, 2);
  answers.take('authorizeAttempt', ASK);

  const verify = () => {
    answers.verify();
  };

  expect(verify).toThrow(
    /^fake Usage:\s+lockPayer: asked 0 of 1 times\s+authorizeAttempt: asked 1 of 2 times$/,
  );
});

test('USG-238 answers that were all asked for pass the check', () => {
  const answers = new ToldAnswers();
  answers.tell('lockPayer', MISSING);
  answers.tell('authorizeAttempt', CLOSED, 2);
  answers.take('authorizeAttempt', ASK);
  answers.take('authorizeAttempt', ASK);
  answers.take('lockPayer', 'user-1');

  const verify = () => {
    answers.verify();
  };

  expect(verify).not.toThrow();
});
