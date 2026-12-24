import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { id, startRecord } from '../../test/fixtures/api';
import type { useStart } from '../use-start';
import { UnresolvedStart } from './unresolved-start';

const show = (patch: Partial<ReturnType<typeof useStart>> = {}) => {
  const sendAgain = vi.fn();
  const start: ReturnType<typeof useStart> = {
    record: startRecord(id(9)),
    blocked: true,
    unreadable: false,
    sending: false,
    sentMode: undefined,
    resent: false,
    outcome: null,
    start: vi.fn(),
    sendAgain,
    ...patch,
  };
  render(<UnresolvedStart start={start} />);
  return sendAgain;
};

describe('UnresolvedStart', () => {
  it('STW-25 STW-16 alerts that the start is uncertain, checks it or sends it again from the keyboard', async () => {
    const user = userEvent.setup();
    const sendAgain = show();
    const alert = within(screen.getByRole('alert'));
    expect(alert.getByRole('link', { name: 'Check status' })).toHaveAttribute(
      'href',
      `/stories/starts/${id(9)}`,
    );
    await user.tab();
    expect(
      alert.getByRole('button', { name: 'Send the same start again' }),
    ).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(sendAgain).toHaveBeenCalledTimes(1);
  });

  it.each([{ sending: true }, { record: null }])(
    'STW-20 says nothing while %j',
    (patch) => {
      show(patch);
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    },
  );
});
