import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { findDialog, freezeButton } from '../../test/fixtures/actions';
import { renderWithClient } from '../../test/fixtures/render';
import {
  change,
  missingAccount,
  OWNER_TAG,
  usage,
} from '../../test/fixtures/usage';
import { AccountFreeze } from './account-freeze';

const show = (
  read: ReturnType<typeof usage> | ReturnType<typeof missingAccount>,
  changeable = true,
) =>
  renderWithClient(
    <AccountFreeze
      ownerTag={OWNER_TAG}
      targetUserId="u1"
      usage={read}
      changeable={changeable}
      current
    />,
  );

const button = () => screen.queryByRole('button', { name: /spending/ });

describe('AccountFreeze', () => {
  it('ADW-35 ADW-63 shows both freezes and offers the change the grant allows', () => {
    show(usage());
    expect(screen.getByText(/The whole platform is/)).toBeInTheDocument();
    expect(screen.getByText(/This account is/)).toBeInTheDocument();
    expect(button()).toBeEnabled();
  });

  it('ADW-63 offers no change without the grant', () => {
    show(usage(), false);
    expect(button()).toBeNull();
  });

  it('ADW-35 says nothing of an account that does not exist', () => {
    show(missingAccount());
    expect(screen.queryByText(/This account is/)).not.toBeInTheDocument();
    expect(button()).toBeNull();
  });

  it.each([
    [null, /New provider calls are allowed again, within the allowance/],
    [change(true, '2'), /the whole platform is.*until that is unfrozen too/],
  ])(
    'ADW-65 the unfreeze dialog promises calls only when the platform is not frozen',
    async (platformFreeze, words) => {
      show(usage({ accountFreeze: change(true, '4'), platformFreeze }));
      expect(screen.getByText('This account is frozen.')).toBeInTheDocument();
      await userEvent.setup().click(freezeButton('Unfreeze'));
      expect(await findDialog('Unfreeze')).toHaveTextContent(words);
    },
  );
});
