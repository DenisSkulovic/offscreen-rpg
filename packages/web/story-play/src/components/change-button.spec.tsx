import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { ChangeButton } from './change-button';

describe('ChangeButton', () => {
  it('SPW-93 while it waits it cannot be pressed, stays reachable and names its reason', async () => {
    const press = vi.fn();
    render(
      <>
        <p id="reason">Save or discard your change first.</p>
        <ChangeButton
          areaRef={{ current: null }}
          heldBy="reason"
          onClick={press}
        >
          Keep this setup
        </ChangeButton>
      </>,
    );
    const button = screen.getByRole('button', { name: 'Keep this setup' });
    expect(button).toHaveAccessibleDescription(
      'Save or discard your change first.',
    );
    button.focus();
    expect(button).toHaveFocus();
    await userEvent.click(button);
    expect(press).not.toHaveBeenCalled();
  });
});
