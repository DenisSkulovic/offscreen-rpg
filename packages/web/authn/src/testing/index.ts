import { QueryClient } from '@tanstack/react-query';
import { scopeDefaults } from '../scope-defaults';

/**
 * A client with the session scope's policy; only the wait before a retry is shorter.
 * @public Only tests of other packages use it.
 */
export function scopedQueryClient(scope = new AbortController().signal) {
  const defaults = scopeDefaults(scope);
  return new QueryClient({
    defaultOptions: {
      ...defaults,
      queries: { ...defaults.queries, retryDelay: 1 },
    },
  });
}
