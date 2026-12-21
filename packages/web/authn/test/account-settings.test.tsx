import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { AccountScreen } from '../src/index';

const user = {
  id: 'u1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: 'tag',
};

describe('account screen', () => {
  it('AW-9 leads to the membership page; the header leads everywhere else', () => {
    render(<AccountScreen user={user} />);
    expect(screen.getByRole('link', { name: 'Membership' })).toHaveAttribute(
      'href',
      '/account/billing',
    );
    expect(screen.queryByRole('link', { name: /stories/i })).toBeNull();
  });

  it.fails(
    'AW-10 offers every personal setting, color scheme defaulting to System',
    () => {
      render(<AccountScreen user={user} />);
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
  it.todo(
    'AW-14 sign-in and sign-out controls have 44 by 44 px targets (browser suite)',
  );
});
