import { expect, test } from 'vitest';

import type { AccountClosureRepository } from './account-closure.repository.js';
import { AccountErasureService } from './account-erasure.service.js';

/** The service over a deletion that did or did not find a claimed account. */
function setup({ deleted, user }: { deleted: boolean; user: boolean }) {
  const repository: Pick<
    AccountClosureRepository,
    'claimDue' | 'deleteClaimedUser' | 'hasUser' | 'readOverdue'
  > = {
    claimDue: async () => await Promise.resolve<string | undefined>(undefined),
    deleteClaimedUser: async () => await Promise.resolve(deleted),
    hasUser: async () => await Promise.resolve(user),
    readOverdue: async () =>
      await Promise.resolve({ count: 0, oldestAgeSeconds: 0 }),
  };
  return new AccountErasureService(repository);
}

test('AN-125 forgetting a claimed account, or one already gone, succeeds', async () => {
  const claimed = setup({ deleted: true, user: false });
  expect(await claimed.forget('user-1')).toBe('forgotten');
  const gone = setup({ deleted: false, user: false });
  expect(await gone.forget('user-1')).toBe('forgotten');
});

test('AN-125 an account that stands unclaimed is refused', async () => {
  const standing = setup({ deleted: false, user: true });
  expect(await standing.forget('user-1')).toBe('refused');
});
