import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PREMISE_LIMIT } from '../premise';
import { PremiseField } from './premise-field';

const field = () =>
  screen.getByRole('textbox', { name: 'What is your story about?' });
const show = (value: string, checked = false, onChange = vi.fn()) =>
  render(
    <PremiseField
      ref={{ current: null }}
      value={value}
      checked={checked}
      onChange={onChange}
    />,
  );

describe('PremiseField', () => {
  it('STW-11 STW-53 states the size against the bound, in the direction of the text', () => {
    show('Fish \u{1F600}');
    expect(field()).toHaveAccessibleDescription(`7 / ${String(PREMISE_LIMIT)}`);
    expect(field()).not.toHaveAttribute('aria-invalid');
    expect(field()).toHaveAttribute('dir', 'auto');
  });

  it('STW-11 STW-29 says when the text is over the bound, and keeps it', () => {
    const over = 'a'.repeat(PREMISE_LIMIT + 1);
    show(over);
    expect(field()).toHaveAccessibleDescription(
      `${String(PREMISE_LIMIT + 1)} / ${String(PREMISE_LIMIT)} This is too long to begin.`,
    );
    expect(screen.getByRole('alert')).toHaveTextContent(/too long to begin/);
    expect(field()).toHaveAttribute('aria-invalid', 'true');
    expect(field()).toHaveValue(over);
  });

  it('STW-11 calls a blank prompt wrong only once Begin was pressed', () => {
    const { unmount } = show(' ');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    unmount();
    show(' ', true);
    expect(field()).toHaveAccessibleDescription(
      /Write what your story is about/,
    );
    expect(field()).toHaveAttribute('aria-invalid', 'true');
  });

  it('STW-11 reports the text exactly as typed', async () => {
    const onChange = vi.fn();
    show('', false, onChange);
    await userEvent.type(field(), ' ');
    expect(onChange).toHaveBeenCalledWith({ premise: ' ' });
  });

  it.todo(
    'STW-37 a prompt typed before sign-in is restored exactly after sign-in',
  );
});
