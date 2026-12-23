import { describe, expect, it } from 'vitest';
import { authOperation } from '../test/fixtures/auth-api';
import { authClient } from './auth-client';

describe('authClient', () => {
  it("AW-1 asks for the provider sign-in on Web's own origin", async () => {
    const signIn = authOperation('sign-in/social', 'accepted');
    await authClient.signIn.social({ provider: 'github' });
    expect(signIn.sent).toEqual([
      {
        url: 'http://localhost:3000/api/auth/sign-in/social',
        body: { provider: 'github' },
      },
    ]);
  });

  it("AW-6 asks for sign-out on Web's own origin and answers a refusal as an error", async () => {
    const signOut = authOperation('sign-out', 'refused');
    const result = await authClient.signOut();
    expect(signOut.sent.map((request) => request.url)).toEqual([
      'http://localhost:3000/api/auth/sign-out',
    ]);
    expect(result.error?.status).toBe(403);
  });
});
