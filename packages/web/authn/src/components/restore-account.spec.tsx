import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { restoration } from '../../test/fixtures/restoration-api';
import { Scoped } from '../../test/fixtures/scope';
import { closure } from '../../test/fixtures/users';
import { RestoreAccount } from './restore-account';

const GONE = 'This account can no longer be restored.';
const restoreButton = () =>
  screen.queryByRole('button', { name: 'Restore my account' });

describe('RestoreAccount', () => {
  it('AW-43 announces the wait, and says that it could not confirm', async () => {
    const api = restoration();
    render(<RestoreAccount closure={closure()} over={false} />, {
      wrapper: Scoped,
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Restore my account' }),
    );
    expect(await screen.findByText('Restoring your account…')).toHaveAttribute(
      'role',
      'status',
    );
    await act(() => api.answer('failed'));
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'We could not confirm that your account was restored. Please try again.',
    );
    expect(restoreButton()).toBeInTheDocument();
  });

  it('AW-43 offers no restoring once the server says the time has passed', async () => {
    restoration('expired');
    render(<RestoreAccount closure={closure()} over={false} />, {
      wrapper: Scoped,
    });
    await userEvent.click(
      screen.getByRole('button', { name: 'Restore my account' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(GONE);
    expect(restoreButton()).not.toBeInTheDocument();
    expect(screen.queryByText(/You can have it back/)).not.toBeInTheDocument();
  });

  it('AW-43 offers no restoring on a page read after the time given', () => {
    render(<RestoreAccount closure={closure()} over />, { wrapper: Scoped });
    expect(screen.getByText(GONE)).toBeInTheDocument();
    expect(restoreButton()).not.toBeInTheDocument();
  });
});
