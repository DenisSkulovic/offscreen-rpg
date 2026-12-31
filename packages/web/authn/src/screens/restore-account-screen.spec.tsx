import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { Scoped } from '../../test/fixtures/scope';
import { closure } from '../../test/fixtures/users';
import { RestoreAccountScreen } from './restore-account-screen';

describe('RestoreAccountScreen', () => {
  it('AW-30 AW-43 says whose account is deleted, since and until when, and offers to restore it or sign out', () => {
    const { container } = render(
      <RestoreAccountScreen closure={closure()} over={false} />,
      {
        wrapper: Scoped,
      },
    );
    expect(container.querySelectorAll('main')).toHaveLength(1);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Your account is deleted',
      }),
    ).toBeInTheDocument();
    expect(screen.getByText('Ada')).toHaveAttribute('dir', 'auto');
    expect(screen.getByRole('main')).toHaveTextContent(
      /\(ada@example\.com\), you deleted this account on .*2026\. You can have it back until .*29(98|99).*\.\s*Nothing comes back until you confirm\./,
    );
    expect(
      [...container.querySelectorAll('time')].map((time) => time.dateTime),
    ).toEqual(['2026-12-01T10:00:00.000Z', '2999-01-01T00:00:00.000Z']);
    expect(
      screen.getByRole('button', { name: 'Restore my account' }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Sign out' }),
    ).toBeInTheDocument();
  });

  it('AW-43 offers only to sign out after the time given', () => {
    render(<RestoreAccountScreen closure={closure()} over />, {
      wrapper: Scoped,
    });
    expect(
      screen.getByText('This account can no longer be restored.'),
    ).toBeInTheDocument();
    expect(
      screen.getAllByRole('button').map((button) => button.textContent),
    ).toEqual(['Sign out']);
  });
});
