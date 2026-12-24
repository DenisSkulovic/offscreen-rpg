import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AccountAction } from './account-action';

function show(status: 'idle' | 'pending' | 'failed') {
  const onPress = vi.fn();
  render(
    <AccountAction
      status={status}
      label="Leave"
      pendingLabel="Leaving…"
      failure="We could not leave."
      onPress={onPress}
    />,
  );
  return { onPress, button: screen.getByRole('button', { name: 'Leave' }) };
}

describe('AccountAction', () => {
  it('AW-2 AW-8 reports a press, with nothing announced yet', async () => {
    const { onPress, button } = show('idle');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });

  it('AW-2 AW-8 while pending it announces the wait, keeps its name and ignores a press', async () => {
    const { onPress, button } = show('pending');
    expect(screen.getByRole('status')).toHaveTextContent('Leaving…');
    await userEvent.tab();
    expect(button).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    expect(onPress).not.toHaveBeenCalled();
  });

  it('AW-3 AW-7 after a failure it says so and can be pressed again', async () => {
    const { onPress, button } = show('failed');
    expect(screen.getByRole('alert')).toHaveTextContent('We could not leave.');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await userEvent.click(button);
    expect(onPress).toHaveBeenCalledOnce();
  });
});
