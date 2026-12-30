import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from './button';

describe('Button', () => {
  it('DS-34 renders a native button with forwarded type and ref', () => {
    const ref = createRef<HTMLButtonElement>();
    render(
      <Button ref={ref} type="submit">
        Go
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Go' });
    expect(button.tagName).toBe('BUTTON');
    expect(button).toHaveAttribute('type', 'submit');
    expect(button).toHaveAttribute('data-slot', 'button');
    expect(ref.current).toBe(button);
  });

  it('DS-34 defaults to type=button', () => {
    render(<Button>Plain</Button>);
    expect(screen.getByRole('button', { name: 'Plain' })).toHaveAttribute(
      'type',
      'button',
    );
  });

  it('DS-25 refuses clicks while disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Off
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Off' }));
    expect(onClick).not.toHaveBeenCalled();
  });

  it('DS-34 calls onClick when enabled', async () => {
    const onClick = vi.fn();
    render(<Button onClick={onClick}>On</Button>);
    await userEvent.click(screen.getByRole('button', { name: 'On' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });

  it('DS-34 lets a string className override conflicting dimension classes', () => {
    render(
      <Button className="h-auto min-h-11 w-full border-input py-2 whitespace-normal">
        Wide
      </Button>,
    );
    const { className } = screen.getByRole('button', { name: 'Wide' });
    const tokens = className.split(/\s+/);
    for (const kept of [
      'h-auto',
      'min-h-11',
      'w-full',
      'whitespace-normal',
      'border-input',
      'py-2',
    ]) {
      expect(tokens).toContain(kept);
    }
    for (const dropped of ['h-8', 'whitespace-nowrap', 'border-transparent']) {
      expect(tokens).not.toContain(dropped);
    }
  });

  it('DS-34 passes the component state to a function className', () => {
    const className = vi.fn((state: { disabled: boolean }) =>
      state.disabled ? 'state-disabled' : 'state-enabled',
    );
    const { rerender } = render(<Button className={className}>State</Button>);
    expect(screen.getByRole('button', { name: 'State' })).toHaveClass(
      'state-enabled',
    );
    rerender(
      <Button className={className} disabled>
        State
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'State' });
    expect(button).toHaveClass('state-disabled');
    expect(button).not.toHaveClass('state-enabled');
    expect(button).toHaveClass('inline-flex');
  });

  it('DS-43 pending shows a spinner and its state without changing the name', () => {
    const { container, rerender } = render(<Button>Subscribe</Button>);
    expect(container.querySelector('[data-slot="spinner"]')).toBeNull();
    rerender(<Button pending>Subscribe</Button>);
    const button = screen.getByRole('button', { name: 'Subscribe' });
    expect(button).toHaveAttribute('aria-disabled', 'true');
    expect(button).toBeEnabled();
    expect(button.firstElementChild).toHaveAttribute('data-slot', 'spinner');
  });

  it('DS-43 pending ignores presses', async () => {
    const onClick = vi.fn();
    render(
      <Button pending onClick={onClick}>
        Subscribe
      </Button>,
    );
    await userEvent.click(screen.getByRole('button', { name: 'Subscribe' }));
    await userEvent.keyboard('{Enter} ');
    expect(onClick).not.toHaveBeenCalled();
  });

  // Not built: there are no tones yet. What only a browser shows moves to a browser test with them.
  it.todo('DS-72 has each of seven tones, and looks as before without one');
  it.todo('DS-74 glows in the color of its tone, and takes no more room');
  it.todo('DS-75 shows each of eight signs before its text');
  it.todo('DS-76 has the same name with and without a sign');
  it.todo('DS-78 shows focus, disabled and pending alike in every tone');
});
