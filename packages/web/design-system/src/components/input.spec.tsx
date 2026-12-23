import { createRef, type ChangeEvent } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { focusOutline } from '../../test/fixtures/focus-outline';
import { Input } from './input';

describe('Input', () => {
  it('DS-34 forwards ref to the native input and calls onChange when typing', async () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn<(event: ChangeEvent<HTMLInputElement>) => void>();
    render(<Input ref={ref} onChange={onChange} aria-label="Ref target" />);
    const input = screen.getByLabelText('Ref target');
    expect(ref.current).toBe(input);
    expect(input.tagName).toBe('INPUT');

    await userEvent.type(input, 'x');
    expect(onChange).toHaveBeenCalled();
    const lastEvent = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0];
    expect(lastEvent?.target.value).toBe('x');
  });
});

describe('Standalone keyboard focus outline', () => {
  it('DS-22 keeps the focus outline under ordinary and state-callback className', () => {
    render(
      <>
        <Input aria-label="Plain" className="string-mark" />
        <Input aria-label="Stateful" className={() => 'callback-mark'} />
      </>,
    );
    const targets = [
      [screen.getByLabelText('Plain'), 'string-mark'],
      [screen.getByLabelText('Stateful'), 'callback-mark'],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});
