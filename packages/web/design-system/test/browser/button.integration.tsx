import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { userEvent } from 'vitest/browser';
import { Button, ButtonLink } from '../../src';

afterEach(() => {
  cleanup();
  delete document.documentElement.dataset.motion;
});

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

describe('DS-43 pending button under the pointer', () => {
  it.each([
    'default',
    'outline',
    'secondary',
    'ghost',
    'destructive',
    'link',
  ] as const)('DS-43 a pending %s button does not change', async (variant) => {
    // Without motion the hover look applies at once, so nothing is awaited.
    document.documentElement.dataset.motion = 'reduce';
    render(
      <>
        <Button variant={variant}>Idle</Button>
        <Button variant={variant} pending>
          Sending
        </Button>
      </>,
    );
    const look = (el: Element) => {
      const { backgroundColor, color, textDecorationLine } =
        getComputedStyle(el);
      return [backgroundColor, color, textDecorationLine].join(' ');
    };
    const idle = screen.getByRole('button', { name: 'Idle' });
    const pending = screen.getByRole('button', { name: 'Sending' });
    const resting = look(pending);
    expect(look(idle)).toBe(resting);

    await userEvent.hover(idle);
    expect(look(idle)).not.toBe(resting);
    await userEvent.hover(pending, { force: true });
    expect(pending.matches(':hover')).toBe(true);
    expect(look(pending)).toBe(resting);
  });
});

describe('DS-25 disabled fieldset', () => {
  it('DS-25 a button disabled by its fieldset looks disabled', () => {
    render(
      <fieldset disabled>
        <Button>Off</Button>
      </fieldset>,
    );
    const button = screen.getByRole('button', { name: 'Off' });
    expect(button).toBeDisabled();
    expect(getComputedStyle(button).opacity).toBe('0.5');
  });
});

/** The space between the inside of the control and the first letter of its text. */
function textStart(control: HTMLElement) {
  const range = document.createRange();
  range.selectNodeContents(control);
  return (
    range.getBoundingClientRect().left - control.getBoundingClientRect().left
  );
}

describe('DS-44 wrapping sizes', () => {
  it('DS-44 touch centers its text and choice aligns it at the start', () => {
    render(
      <div className="flex w-64 flex-col">
        <Button size="touch">Go</Button>
        <Button size="choice">Row</Button>
      </div>,
    );
    const choice = screen.getByRole('button', { name: 'Row' });
    expect(textStart(choice)).toBeLessThan(24);
    expect(getComputedStyle(choice).textAlign).toBe('start');
    expect(
      textStart(screen.getByRole('button', { name: 'Go' })),
    ).toBeGreaterThan(90);
  });

  it.each(['touch', 'choice'] as const)(
    'DS-44 %s is at least 44 px high and wraps long text inside its container',
    (size) => {
      const long = 'Ask the ferry keeper why the lamp has been dark so long';
      render(
        <div className="flex w-48">
          <div className="min-w-0">
            <Button size={size}>Go</Button>
            <Button size={size}>{long}</Button>
            <ButtonLink size={size} href="/ferry">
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
    },
  );
});
