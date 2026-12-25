import { storedRow } from '@offscreen/db/testing';
import { usageFreezeChange } from '../../src/db/tables/index.js';

export type Rows = readonly Record<string, unknown>[];

export const ACCOUNT = '00000000-0000-4000-8000-000000000001';
export const CHANGE = '00000000-0000-4000-8000-000000000002';
export const AT = '2026-12-22T10:00:00.000Z';

/** The record of an account's first change, which froze it. */
export function recorded(
  values: Record<string, unknown> = {},
): Record<string, unknown> {
  return storedRow(usageFreezeChange, {
    change_id: CHANGE,
    account_id: ACCOUNT,
    version: 1,
    frozen: true,
    operator_id: 'operator',
    reason: 'why',
    changed_at: AT,
    ...values,
  });
}
