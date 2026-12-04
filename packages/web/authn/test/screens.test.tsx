import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { AccountScreen, SignInScreen } from '../src/index';

vi.mock('../src/auth-client', () => ({ authClient: {} }));

describe('screens', () => {
  it('renders the sign-in screen with and without the failure notice', () => {
    const { rerender } = render(<SignInScreen failed={false} />);
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.queryByRole('alert')).toBeNull();
    rerender(<SignInScreen failed />);
    expect(screen.getByRole('alert')).toHaveTextContent('Sign-in was not completed');
  });

  it('renders the account screen with the user and a sign-out control', () => {
    render(<AccountScreen user={{ id: 'u1', name: 'Ada', email: 'ada@example.com' }} />);
    expect(screen.getByText('Ada')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });
});
