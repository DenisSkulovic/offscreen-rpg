import { describe, expect, it, vi } from 'vitest';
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

  it.each([
    {
      operation: 'sign-in/social' as const,
      call: () => authClient.signIn.social({ provider: 'github' }),
    },
    {
      // As the hook sends it: with the signal of its scope, which must not remove the deadline.
      operation: 'sign-out' as const,
      call: () =>
        authClient.signOut({
          fetchOptions: { signal: new AbortController().signal },
        }),
    },
  ])(
    'AW-38 a $operation that the server does not answer ends at the deadline of a command',
    async ({ operation, call }) => {
      const deadline = new AbortController();
      const timeout = vi
        .spyOn(AbortSignal, 'timeout')
        .mockReturnValue(deadline.signal);
      const asked = authOperation(operation);
      const pending = call();
      pending.catch(() => undefined);
      await vi.waitFor(() => {
        expect(asked.sent).toHaveLength(1);
      });

      expect(timeout).toHaveBeenCalledWith(15_000);
      deadline.abort(new DOMException('deadline', 'TimeoutError'));
      await expect(pending).rejects.toMatchObject({ name: 'TimeoutError' });
      timeout.mockRestore();
    },
  );
});
