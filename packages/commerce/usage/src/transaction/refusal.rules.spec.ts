import { expect, test } from 'vitest';
import { conflict, refused } from './refusal.rules.js';

test('USG-70 a refusal names its code', () => {
  expect(refused('frozen')).toStrictEqual({ kind: 'refused', code: 'frozen' });
});

test('USG-89 USG-193 a conflict is told apart from a refusal', () => {
  expect(conflict).toStrictEqual({ kind: 'conflict' });
});
