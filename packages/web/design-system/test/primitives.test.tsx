import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button, Card, CardContent, CardHeader } from '../src';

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
      <Button className="h-auto min-h-11 w-full whitespace-normal border-input py-2">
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
    expect(screen.getByRole('button', { name: 'State' }).className).toContain(
      'state-enabled',
    );
    rerender(
      <Button className={className} disabled>
        State
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'State' });
    expect(button.className).toContain('state-disabled');
    expect(button.className).not.toContain('state-enabled');
    expect(button.className).toContain('inline-flex');
  });
});

describe('Card', () => {
  it('renders children and data slots', () => {
    render(
      <Card data-testid="card">
        <CardHeader>Head</CardHeader>
        <CardContent>Body</CardContent>
      </Card>,
    );
    expect(screen.getByTestId('card')).toHaveAttribute('data-slot', 'card');
    expect(screen.getByText('Head')).toHaveAttribute(
      'data-slot',
      'card-header',
    );
    expect(screen.getByText('Body')).toHaveAttribute(
      'data-slot',
      'card-content',
    );
  });
});
