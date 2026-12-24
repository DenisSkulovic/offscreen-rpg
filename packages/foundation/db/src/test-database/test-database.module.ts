import type { TestDatabase } from './test-database.client';

export function createTestDatabase(
  _options: { readonly upTo?: string } = {},
): Promise<TestDatabase> {
  return Promise.reject(new Error('not built'));
}
