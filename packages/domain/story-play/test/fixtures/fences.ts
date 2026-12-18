import type { Tx } from '@offscreen/db';
import type { FenceGrant } from '../../src/legacy/writing/attempts/fence.js';

/** What a fence grants an attempt that holds authority. */
export const grantOf = (attemptId = 'a'): FenceGrant => ({
  memberId: 'm',
  admissionId: 'adm',
  attemptId,
  ordinal: 1,
});

/** A fence that grants, or raises `error` when it is given one. */
export const fenceOf =
  (error?: Error, attemptId = 'a') =>
  (_tx: Tx): Promise<FenceGrant> =>
    error === undefined
      ? Promise.resolve(grantOf(attemptId))
      : Promise.reject(error);

/** The fence of a case that never reaches it. */
export const unusedFence = (_tx: Tx): Promise<FenceGrant> =>
  Promise.reject(new Error('this case does not reach the fence'));
