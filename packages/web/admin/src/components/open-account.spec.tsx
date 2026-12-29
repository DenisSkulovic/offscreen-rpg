import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { renderWithClient } from '../../test/fixtures/render';
import { navigate, WithRouter } from '../../test/fixtures/router';
import { OpenAccount } from './open-account';

const field = () => screen.getByRole('textbox', { name: 'Account reference' });

describe('OpenAccount', () => {
  it.each(['', '   ', 'x'.repeat(257), '.', ' .. '])(
    'ADW-87 says at the field what is wrong with %j and opens nothing',
    async (typed) => {
      navigate.mockClear();
      renderWithClient(
        <WithRouter>
          <OpenAccount />
        </WithRouter>,
      );
      const user = userEvent.setup();
      if (typed) {
        await user.click(field());
        await user.paste(typed);
      }
      await user.click(screen.getByRole('button', { name: 'Open account' }));
      expect(field()).toBeInvalid();
      expect(field()).toHaveFocus();
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Enter an account reference',
      );
      expect(navigate).not.toHaveBeenCalled();
    },
  );
});
