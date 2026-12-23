// Test support for consumers (USG-60). Only test files may import this entry.
// For unit tests, Usage in memory (USG-72).
export {
  fakeUsage,
  type FakeUsage,
  type FakeUsageOptions,
} from './testing/fake-usage.module.js';
export type {
  SeededAttempt,
  SeededOperation,
} from './testing/fake-ledger.mapper.js';
// For integration tests, the operations that seed Usage state.
export { createAccount } from './accounts.js';
export { setFreeze } from './freeze.js';
export { retireLimit, setLimit } from './limits.js';
