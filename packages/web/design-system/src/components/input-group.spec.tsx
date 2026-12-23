import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { createRef } from 'react';
import { wrapperOutline } from '../../test/fixtures/focus-outline';
import {
  InputGroup,
  InputGroupAddon,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea,
} from './input-group';

describe('InputGroupAddon', () => {
  it('focuses the input when a non-button part of the addon is pressed, and leaves buttons alone', async () => {
    render(
      <InputGroup>
        <InputGroupInput aria-label="Grouped" />
        <InputGroupAddon align="inline-end">
          <span>Suffix</span>
          <InputGroupButton>Go</InputGroupButton>
        </InputGroupAddon>
      </InputGroup>,
    );
    const input = screen.getByLabelText('Grouped');
    await userEvent.click(screen.getByRole('button', { name: 'Go' }));
    expect(input).not.toHaveFocus();
    await userEvent.click(screen.getByText('Suffix'));
    expect(input).toHaveFocus();
  });
});

describe('InputGroupButton className', () => {
  it('DS-34 DS-25 applies string and state-callback classes and forwards ref and events', async () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <InputGroup>
        <InputGroupButton ref={ref} className="string-mark" onClick={onClick}>
          One
        </InputGroupButton>
        <InputGroupButton className={() => 'callback-mark'}>
          Two
        </InputGroupButton>
        <InputGroupButton disabled onClick={onClick}>
          Three
        </InputGroupButton>
      </InputGroup>,
    );
    expect(screen.getByRole('button', { name: 'One' })).toHaveClass(
      'string-mark',
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'One' }));
    expect(screen.getByRole('button', { name: 'Two' })).toHaveClass(
      'callback-mark',
    );
    await userEvent.click(screen.getByRole('button', { name: 'One' }));
    await userEvent.click(screen.getByRole('button', { name: 'Three' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

describe('Composite keyboard focus ownership', () => {
  it('DS-22 draws the outline on InputGroup and not on its inner control', () => {
    render(
      <InputGroup>
        <InputGroupInput aria-label="Grouped" />
        <InputGroupTextarea aria-label="Grouped notes" />
        <InputGroupButton>Addon</InputGroupButton>
      </InputGroup>,
    );
    expect(screen.getByRole('group')).toHaveClass(
      ...wrapperOutline('input-group-control'),
    );
    for (const name of ['Grouped', 'Grouped notes']) {
      const control = screen.getByLabelText(name);
      expect(control).toHaveAttribute('data-slot', 'input-group-control');
      expect(control).toHaveClass('focus-visible:outline-none');
      expect(control).not.toHaveClass('focus-visible:outline-solid');
    }
    expect(screen.getByRole('button', { name: 'Addon' })).not.toHaveClass(
      'focus-visible:outline-none',
    );
  });
});
