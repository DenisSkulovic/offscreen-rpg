import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { Scoped } from '../../test/fixtures/scope';
import { currentUser } from '../../test/fixtures/users';
import { server } from '../../test/server';
import { OwnerScope } from './owner-scope';
import { SignOutButton } from './sign-out-button';

describe('SignOutButton', () => {
  it('AW-7 AW-8 says that it is signing out, and that it could not be confirmed', async () => {
    const signOut = authOperation('sign-out');
    render(<SignOutButton />, { wrapper: Scoped });
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent('Signing out…');
      expect(signOut.sent).toHaveLength(1);
    });
    await act(() => signOut.answer('refused'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Sign-out could not be confirmed, so you may still be signed in.',
    );
  });

  it('AW-29 carries the owner tag of its page', async () => {
    const tags: (string | null)[] = [];
    server.use(
      http.post('*/api/auth/sign-out', ({ request }) => {
        tags.push(request.headers.get('x-offscreen-owner'));
        return HttpResponse.json({ message: 'x' }, { status: 403 });
      }),
    );
    const { ownerTag } = currentUser();
    render(
      <OwnerScope ownerTag={ownerTag}>
        <SignOutButton />
      </OwnerScope>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    await screen.findByRole('alert');
    expect(tags).toEqual([ownerTag]);
  });

  it('AW-29 AW-17 an old page whose sign-out is refused for its tag asks for a reload', async () => {
    server.use(
      http.post('*/api/auth/sign-out', () =>
        HttpResponse.json({ code: 'web_owner_changed' }, { status: 409 }),
      ),
    );
    render(
      <OwnerScope ownerTag={currentUser().ownerTag}>
        <SignOutButton />
      </OwnerScope>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your session needs refreshing. Reload to continue securely.',
    );
  });
});
