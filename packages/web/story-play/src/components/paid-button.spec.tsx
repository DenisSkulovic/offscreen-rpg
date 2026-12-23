import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PaidButton } from './paid-button';

describe('PaidButton', () => {
  it('SPW-5 SPW-33 sends on a click or the keyboard, under its own label', async () => {
    const onSend = vi.fn();
    render(<PaidButton label="Wade in" disabled={false} onSend={onSend} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wade in' }));
    await userEvent.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledTimes(2);
  });

  it('SPW-6 sends nothing while disabled', async () => {
    const onSend = vi.fn();
    render(<PaidButton label="Wade in" disabled onSend={onSend} />);
    await userEvent.click(screen.getByRole('button', { name: 'Wade in' }));
    expect(onSend).not.toHaveBeenCalled();
  });
});
