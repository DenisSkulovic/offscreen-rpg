import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { StartControl } from './start-control';

const idle = { sending: false, blocked: false, disabled: false };

function show(state: typeof idle, onSubmit = vi.fn()) {
  render(
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSubmit();
      }}
    >
      <StartControl label="Begin" {...state} />
    </form>,
  );
  return screen.getByRole('button', { name: 'Begin' });
}

describe('StartControl', () => {
  it('STW-34 STW-29 submits its form from the keyboard and shows no amount', async () => {
    const onSubmit = vi.fn();
    const user = userEvent.setup();
    const button = show(idle, onSubmit);
    await user.tab();
    expect(button).toHaveFocus();
    await user.keyboard('{Enter}');
    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('status')).toBeEmptyDOMElement();
    expect(document.body.textContent).not.toMatch(/\$/);
  });

  it.each(['sending', 'blocked', 'disabled'] as const)(
    'STW-16 cannot be pressed while %s',
    (reason) => {
      expect(show({ ...idle, [reason]: true })).toBeDisabled();
    },
  );

  it('STW-30 says politely that the start is being sent', () => {
    show({ ...idle, sending: true });
    expect(screen.getByRole('status')).toHaveTextContent(
      'Starting your story.',
    );
  });
});
