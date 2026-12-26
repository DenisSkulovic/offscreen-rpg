import type { DefaultOptions } from '@tanstack/react-query';
import { retryTransientOnce } from '@offscreen/web-http';

declare module '@tanstack/react-query' {
  interface Register {
    /** `scope` is aborted when the session scope ends. A mutation with its own `meta` must pass it on. */
    mutationMeta: { scope: AbortSignal };
  }
}

/**
 * How every read and command under the session scope behaves (AW-20, AW-35). A feature states only its
 * exceptions. `retry: false` alone would hold a command while offline and send it later, so
 * `networkMode` makes it run at once or fail.
 */
export const scopeDefaults = (scope: AbortSignal): DefaultOptions => ({
  queries: { staleTime: 30_000, retry: retryTransientOnce },
  mutations: { networkMode: 'always', retry: false, meta: { scope } },
});
