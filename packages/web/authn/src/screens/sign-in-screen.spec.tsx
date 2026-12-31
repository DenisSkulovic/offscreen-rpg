import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { authOperation } from '../../test/fixtures/auth-api';
import { SignInScreen } from './sign-in-screen';

describe('SignInScreen', () => {
  it('AW-1 AW-4 the sign-in screen offers the provider and shows the failure notice only when told', () => {
    const { rerender } = render(
      <SignInScreen failed={false} destination="/home" />,
    );
    expect(
      screen.getByRole('heading', { name: 'Sign in' }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    rerender(<SignInScreen failed destination="/home" />);
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Sign-in was not completed',
    );
  });

  it('AW-14 one main, one h1 and a native home link', () => {
    const { container } = render(
      <SignInScreen failed={false} destination="/home" />,
    );
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('link', { name: 'Back to home' })).toHaveAttribute(
      'href',
      '/',
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('AW-1 a visitor starts the sign-in with GitHub', async () => {
    const signIn = authOperation('sign-in/social');
    render(<SignInScreen failed destination="/stories" />);
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Continue with GitHub' }));
    await waitFor(() => {
      expect(signIn.sent.map((request) => request.body)).toEqual([
        {
          provider: 'github',
          callbackURL: '/stories',
          errorCallbackURL: '/sign-in?error=signin&returnTo=%2Fstories',
        },
      ]);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Opening GitHub…');
  });

  it.todo(
    'AW-30 a signed-in person whose account is closed is told so, in place of the sign-in page',
  );
});
