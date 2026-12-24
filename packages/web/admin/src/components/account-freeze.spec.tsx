import { screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { renderWithClient } from '../../test/fixtures/render';
import { missingAccount, OWNER_TAG, usage } from '../../test/fixtures/usage';
import { AccountFreeze } from './account-freeze';

const show = (
  read: ReturnType<typeof usage> | ReturnType<typeof missingAccount>,
  canChange = true,
) =>
  renderWithClient(
    <AccountFreeze
      ownerTag={OWNER_TAG}
      targetUserId="u1"
      usage={read}
      canChange={canChange}
      figuresAreCurrent
    />,
  );

const button = () => screen.queryByRole('button', { name: /spending/ });

describe('AccountFreeze', () => {
  it('ADW-35 shows both freezes and offers the change the grant allows', () => {
    show(usage());
    expect(screen.getByText(/The whole platform is/)).toBeInTheDocument();
    expect(screen.getByText(/This account is/)).toBeInTheDocument();
    expect(button()).toBeEnabled();
  });

  it('ADW-35 offers no change without the grant', () => {
    show(usage(), false);
    expect(button()).toBeNull();
  });

  it('ADW-35 says nothing of an account that does not exist', () => {
    show(missingAccount());
    expect(screen.queryByText(/This account is/)).not.toBeInTheDocument();
    expect(button()).toBeNull();
  });
});
