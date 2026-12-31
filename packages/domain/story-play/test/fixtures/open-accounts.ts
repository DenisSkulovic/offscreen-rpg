import type { AccountClosures } from '../../src/story/account-closures.types.js';

/** No account is closed. */
export const openAccounts: AccountClosures = {
  isClosed: () => Promise.resolve(false),
};
