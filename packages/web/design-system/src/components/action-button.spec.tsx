import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ActionButton } from './action-button';

function show(status: 'idle' | 'pending' | 'failed') {
  const onClick = vi.fn();
  render(
    <ActionButton
      status={status}
      pendingLabel="Saving…"
      failure="It could not be saved."
      onClick={onClick}
    >
      Save
    </ActionButton>,
  );
  return { onClick, button: screen.getByRole('button', { name: 'Save' }) };
}

describe('ActionButton', () => {
  it('DS-52 idle, it says nothing and reports a press', async () => {
    const { onClick, button } = show('idle');
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });

  it('DS-52 pending, it announces the wait, keeps its name and focus, and ignores presses', async () => {
    const { onClick, button } = show('pending');
    expect(screen.getByRole('status')).toHaveTextContent('Saving…');
    await userEvent.tab();
    await userEvent.keyboard('{Enter}');
    await userEvent.click(button);
    expect(button).toHaveFocus();
    expect(onClick).not.toHaveBeenCalled();
  });

  it('DS-52 failed, it says so in an alert and works again', async () => {
    const { onClick, button } = show('failed');
    expect(screen.getByRole('alert')).toHaveTextContent(
      'It could not be saved.',
    );
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    await userEvent.click(button);
    expect(onClick).toHaveBeenCalledOnce();
  });
});
