import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import RootError from '../../app/error';
import HomePage from '../../app/page';
import SignInPage from '../../app/sign-in/page';

describe('public pages', () => {
  it('renders the homepage with sign-in link', () => {
    render(<HomePage />);
    expect(
      screen.getByRole('heading', { name: 'Offscreen RPG' }),
    ).toBeInTheDocument();
    expect(
      screen.getByText('Interactive stories and role-playing adventures.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sign in' })).toHaveAttribute(
      'href',
      '/sign-in',
    );
  });

  it('mounts the sign-in screen and flags only the exact error value', async () => {
    render(await SignInPage({ searchParams: Promise.resolve({}) }));
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    render(
      await SignInPage({ searchParams: Promise.resolve({ error: 'signin' }) }),
    );
    expect(screen.getByRole('alert')).toBeInTheDocument();
    cleanup();
    render(
      await SignInPage({ searchParams: Promise.resolve({ error: 'other' }) }),
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('retries from the root error page with one reset call', async () => {
    const reset = vi.fn();
    render(<RootError error={new Error('test')} reset={reset} />);
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(reset).toHaveBeenCalledTimes(1);
  });
});
