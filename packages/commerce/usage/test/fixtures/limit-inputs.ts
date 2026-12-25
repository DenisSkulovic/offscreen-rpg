import type {
  RetireLimitInput,
  SetLimitInput,
} from '../../src/allowance/limits/limit.schema.js';
import { LIMIT_ACCOUNT } from './limit-row.js';
import { CHANGE } from './limit-statements.js';

const NAMED = {
  changeId: CHANGE,
  mode: 'live',
  accountId: LIMIT_ACCOUNT,
  window: 'lifetime',
  operatorId: 'operator',
  reason: 'why',
} as const;

/** The first setting of an account's allowance. */
export function makeSetting(
  changes: Partial<SetLimitInput> = {},
): SetLimitInput {
  return { ...NAMED, amountMicrousd: 5n, expectedVersion: null, ...changes };
}

/** The retirement of version 2 of it. */
export function makeRetirement(
  changes: Partial<RetireLimitInput> = {},
): RetireLimitInput {
  return { ...NAMED, expectedVersion: 2, ...changes };
}
