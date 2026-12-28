import { onlineManager } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { id, startRecord } from '../../test/fixtures/api';
import { UnresolvedStart } from './unresolved-start';

const show = (status: 'idle' | 'pending') => {
  const onSendAgain = vi.fn();
  render(
    <UnresolvedStart
      record={startRecord(id(9))}
      status={status}
      onSendAgain={onSendAgain}
    />,
  );
  const again = screen.getByRole('button', {
    name: 'Send the same start again',
  });
  again.focus();
  return { again, onSendAgain };
};

describe('UnresolvedStart', () => {
  it('STW-25 STW-16 alerts that the start is uncertain, checks it or sends it again from the keyboard', async () => {
    const { onSendAgain } = show('idle');
    expect(screen.getByRole('alert')).toHaveTextContent('We do not know yet');
    expect(screen.getByRole('link', { name: 'Check status' })).toHaveAttribute(
      'href',
      `/stories/starts/${id(9)}`,
    );
    await userEvent.keyboard('{Enter}');
    expect(onSendAgain).toHaveBeenCalledTimes(1);
  });

  it('STW-89 cannot be sent again without a connection', () => {
    onlineManager.setOnline(false);
    try {
      show('idle');
      expect(
        screen.getByRole('button', { name: 'Send the same start again' }),
      ).toBeDisabled();
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it('STW-16 STW-30 while it is sent again the button keeps the focus and ignores a press', async () => {
    const { again, onSendAgain } = show('pending');
    expect(again).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(onSendAgain).not.toHaveBeenCalled();
  });
});
