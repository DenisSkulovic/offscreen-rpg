import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccountScreen, SignInScreen } from '../src/index';

vi.mock('../src/auth-client', () => ({ authClient: {} }));

const ownerTag = `v1.player.${'a'.repeat(64)}`;

describe('screens', () => {
  it('AW-1 AW-4 the sign-in screen offers the provider and shows the failure notice only when told', () => {
    const { rerender } = render(<SignInScreen failed={false} />);
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<SignInScreen failed />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Sign-in was not completed',
    );
  });

  it('AW-9 the account screen shows the user and the sign-out action', () => {
    render(
      <AccountScreen
        user={{ id: 'u1', name: 'Ada', email: 'ada@example.com', ownerTag }}
      />,
    );
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign out' }),
    ).toBeInTheDocument();
  });

  it('AW-14 one main, one h1 and a native home link', () => {
    const { container } = render(<SignInScreen failed={false} />);
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('AW-9 keeps a long unbroken name and email intact', () => {
    const name = 'N'.repeat(120);
    const email = `${'e'.repeat(100)}@example.com`;
    const { container } = render(
      <AccountScreen user={{ id: 'u1', name, email, ownerTag }} />,
    );
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(
      screen.getByRole('heading', { level: 1, name: 'Account' }),
    ).toBeInTheDocument();
    expect(screen.getByText(name).tagName).toBe('STRONG');
    expect(screen.getByText(/Signed in as/)).toHaveTextContent(`(${email})`);
  });
});
