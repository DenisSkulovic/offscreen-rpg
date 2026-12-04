import { createAuthClient } from 'better-auth/react';

/** Same-origin client for the two operations the product uses: social sign-in and sign-out. */
export const authClient = createAuthClient({ basePath: '/api/auth' });
