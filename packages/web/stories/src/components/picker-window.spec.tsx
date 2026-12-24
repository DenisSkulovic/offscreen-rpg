import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { closed } from '../../test/fixtures/render';
import { PickerWindow } from './picker-window';

function Viewed() {
  const [viewed, setViewed] = useState('first');
  return (
    <button
      type="button"
      onClick={() => {
        setViewed('second');
      }}
    >
      {viewed}
    </button>
  );
}

describe('PickerWindow', () => {
  it('STW-45 closes on Escape, gives the focus back, and starts afresh at the next opening', async () => {
    const user = userEvent.setup();
    render(
      <PickerWindow trigger="Pick" title="Things">
        <Viewed />
      </PickerWindow>,
    );
    const trigger = screen.getByRole('button', { name: 'Pick' });
    await user.click(trigger);
    expect(screen.getByRole('dialog', { name: 'Things' })).toBeVisible();
    await user.click(screen.getByText('first'));
    expect(screen.getByText('second')).toBeVisible();
    await user.keyboard('{Escape}');
    await closed();
    expect(trigger).toHaveFocus();
    await user.click(trigger);
    expect(screen.getByText('first')).toBeVisible();
  });
});
