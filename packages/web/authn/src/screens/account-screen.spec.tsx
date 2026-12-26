import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { Scoped } from '../../test/fixtures/scope';
import { currentUser } from '../../test/fixtures/users';
import { OwnerScope } from '../components/owner-scope';
import { AccountScreen } from './account-screen';

describe('AccountScreen', () => {
  it('AW-9 leads to the membership page; the header leads everywhere else', () => {
    render(<AccountScreen user={currentUser()} />, { wrapper: Scoped });
    expect(screen.getByRole('link', { name: 'Membership' })).toHaveAttribute(
      'href',
      '/account/billing',
    );
    expect(
      screen.queryByRole('link', { name: /stories/i }),
    ).not.toBeInTheDocument();
  });

  it('AW-9 the account screen shows the user and the sign-out action', () => {
    render(<AccountScreen user={currentUser()} />, { wrapper: Scoped });
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign out' }),
    ).toBeInTheDocument();
  });

  it('AW-9 keeps a long unbroken name and email intact', () => {
    const name = 'N'.repeat(120);
    const email = `${'e'.repeat(100)}@example.com`;
    const { container } = render(
      <AccountScreen user={currentUser({ name, email })} />,
      { wrapper: Scoped },
    );
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Account' }),
    ).toBeInTheDocument();
    expect(screen.getByText(name).tagName).toBe('STRONG');
    expect(screen.getByText(/Signed in as/)).toHaveTextContent(`(${email})`);
  });

  it('AW-9 shows a name in the direction of its own script', () => {
    render(<AccountScreen user={currentUser({ name: 'עדה' })} />, {
      wrapper: Scoped,
    });
    expect(screen.getByText('עדה')).toHaveAttribute('dir', 'auto');
  });

  it('AW-6 a participant signs out and leaves for the sign-in page', async () => {
    const signOut = authOperation('sign-out', 'accepted');
    const assign = vi.fn();
    vi.stubGlobal('location', { assign });
    render(<AccountScreen user={currentUser()} />, { wrapper: Scoped });
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Sign out' }));
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith('/sign-in');
    });
    expect(signOut.sent.map((request) => request.url)).toEqual([
      'http://localhost:3000/api/auth/sign-out',
    ]);
  });

  it('AW-17 a sign-out refused because the session is gone ends the scope', async () => {
    authOperation('sign-out', 'expired');
    render(
      <OwnerScope ownerTag="a">
        <AccountScreen user={currentUser()} />
      </OwnerScope>,
    );
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Sign out' }));
    expect(
      await screen.findByText(/Your session needs refreshing/),
    ).toBeInTheDocument();
    expect(screen.queryByText('Ada')).not.toBeInTheDocument();
  });

  it.fails(
    'AW-10 offers every personal setting, color scheme defaulting to System',
    () => {
      render(<AccountScreen user={currentUser()} />, { wrapper: Scoped });
      for (const name of [
        /color scheme/i,
        /text size/i,
        /contrast/i,
        /reduced motion/i,
        /sound/i,
        /no-art|images/i,
      ]) {
        expect(screen.getByRole('group', { name })).toBeInTheDocument();
      }
      expect(screen.getByRole('radio', { name: 'System' })).toBeChecked();
    },
  );

  it.todo('AW-11 shows what a setting changes before it is saved');
  it.todo(
    'AW-12 a setting change is sent once and shown as saved, not saved or not confirmed',
  );
  it.todo(
    'AW-13 a confirmed save re-renders the page from the server with the new settings',
  );
});
