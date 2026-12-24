import { expect, test } from 'vitest';

import { evaluate, verdictForModel } from './model-budget-guard.ts';

const AUTO = 'auto';
const COMPOSER = 'composer-2.5[fast=false]';
const GROK_MEDIUM = 'grok-4.6[effort=medium,fast=false]';
const GROK_WITH_APPROVAL = [
  'grok-4.6[effort=low,fast=false]',
  GROK_MEDIUM,
  'grok-4.6[fast=false,effort=medium]',
];
const BLOCKED = [
  null,
  '',
  'inherit',
  'composer-2.5',
  'composer-2.5[]',
  'composer-2.5[fast=true]',
  'composer-2.5-fast',
  'grok-4.6',
  'grok-4.6[effort=medium]',
  'grok-4.6[fast=false]',
  'grok-4.6[effort=high,fast=false]',
  'grok-4.6[effort=xhigh,fast=false]',
  'grok-4.6[effort=low,fast=true]',
  'grok-4.7[effort=medium,fast=false]',
  'claude-sonnet-5[effort=low,fast=false]',
  'grok-4.6[effort=medium,fast=false,context=256k]',
  'grok-4.6[effort=low,effort=medium,fast=false]',
  'cursor-grok-4.6-medium',
  'composer-2.5[fast=false,fast=true]',
];

/** Both answers for a model: whether it has no refusal, and what the hook tells Cursor. */
const answers = (model: unknown, grokApproved: boolean) => [
  verdictForModel(model, grokApproved) === null,
  evaluate({ subagent_model: model }, { grokApproved }).permission,
];
const ALLOWED = [true, 'allow'];
const DENIED = [false, 'deny'];

test('Auto utility and Composer Standard are allowed default subagent routes', () => {
  expect(answers(AUTO, false)).toEqual(ALLOWED);
  expect(answers(COMPOSER, false)).toEqual(ALLOWED);
});

test.each(GROK_WITH_APPROVAL)('without approval %s is denied', (model) => {
  expect(answers(model, false)).toEqual(DENIED);
});

test.each([AUTO, ...GROK_WITH_APPROVAL])(
  'with named local approval %s is allowed',
  (model) => {
    expect(answers(model, true)).toEqual(ALLOWED);
  },
);

test.each(BLOCKED)('approval does not enable %s', (model) => {
  expect(answers(model, true)).toEqual(DENIED);
});

test.each([
  [null],
  [undefined],
  [{}],
  [[]],
  ['oops'],
  [{ subagent_model: {} }],
])('missing or malformed payload fails closed: %j', (payload) => {
  expect(evaluate(payload, { grokApproved: true }).permission).toBe('deny');
});

test('unapproved Grok cannot silently fall back and opt-in is not inherited via payload', () => {
  const permission = (payload: object) =>
    evaluate(payload, { grokApproved: false }).permission;
  expect(
    permission({ subagent_model: GROK_MEDIUM, owner_approved: true }),
  ).toBe('deny');
  expect(permission({ subagent_model: COMPOSER, owner_approved: false })).toBe(
    'allow',
  );
});
