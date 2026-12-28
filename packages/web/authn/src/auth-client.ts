import { createAuthClient } from 'better-auth/react';
import { WRITE_DEADLINE_MS } from '@offscreen/web-http';

/** Same-origin client for the two operations the product uses: social sign-in and sign-out. */
export const authClient = createAuthClient({
  basePath: '/api/auth',
  fetchOptions: {
    // Not the library's `timeout`, which is dropped where a signal is passed, as a sign-out passes one.
    onRequest: (request) => {
      request.signal = AbortSignal.any([
        request.signal,
        AbortSignal.timeout(WRITE_DEADLINE_MS),
      ]);
    },
  },
});
