import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Button, ButtonLink } from '../../src';

afterEach(cleanup);

/** Sends once, and stays pending as a slow command does. */
function SlowForm({ onSend }: { onSend: () => void }) {
  const [pending, setPending] = useState(false);
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        onSend();
        setPending(true);
      }}
    >
      <input aria-label="Name" />
      <Button type="submit" pending={pending}>
        Send
      </Button>
    </form>
  );
}

describe('DS-43 pending button', () => {
  it('DS-43 keeps focus and sends once, however often it is pressed', async () => {
    const onSend = vi.fn();
    render(<SlowForm onSend={onSend} />);
    const button = screen.getByRole('button', { name: 'Send' });
    await userEvent.click(button);
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toHaveFocus();

    await userEvent.click(button, { force: true });
    await userEvent.keyboard('{Enter} ');
    expect(button).toHaveFocus();

    await userEvent.click(screen.getByLabelText('Name'));
    await userEvent.keyboard('{Enter}');
    expect(onSend).toHaveBeenCalledTimes(1);
  });

  it('DS-43 looks like a disabled button, with a spinner in place of its icon', () => {
    render(
      <>
        <Button disabled>Off</Button>
        <Button pending aria-label="Refresh" size="icon">
          <svg data-testid="icon" />
        </Button>
      </>,
    );
    const pending = screen.getByRole('button', { name: 'Refresh' });
    const { opacity } = getComputedStyle(
      screen.getByRole('button', { name: 'Off' }),
    );
    expect(Number(opacity)).toBeLessThan(1);
    expect(getComputedStyle(pending).opacity).toBe(opacity);
    expect(pending.querySelector('[data-slot="spinner"]')).toBeVisible();
    expect(screen.getByTestId('icon')).not.toBeVisible();
  });
});

describe('DS-44 touch size', () => {
  it('DS-44 is at least 44 px high and wraps long text inside its container', () => {
    const long = 'Ask the ferry keeper why the lamp has been dark so long';
    render(
      <div className="flex w-48">
        <div className="min-w-0">
          <Button size="touch">Go</Button>
          <Button size="touch">{long}</Button>
          <ButtonLink size="touch" href="/ferry">
            {long}
          </ButtonLink>
        </div>
      </div>,
    );
    const short = screen.getByRole('button', { name: 'Go' });
    expect(short.offsetHeight).toBeGreaterThanOrEqual(44);
    for (const el of [
      screen.getByRole('button', { name: long }),
      screen.getByRole('link', { name: long }),
    ]) {
      expect(el.offsetWidth).toBeLessThanOrEqual(192);
      expect(el.offsetHeight).toBeGreaterThan(short.offsetHeight);
      expect(el.scrollWidth).toBeLessThanOrEqual(el.clientWidth);
    }
  });
});
