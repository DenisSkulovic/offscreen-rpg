import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { PREMISE_LIMIT } from '../premise';
import { PremiseField } from './premise-field';

const field = () =>
  screen.getByRole('textbox', { name: 'What is your story about?' });
const show = (value: string, onChange = vi.fn()) =>
  render(<PremiseField value={value} onChange={onChange} />);

describe('PremiseField', () => {
  it('STW-11 counts UTF-16 code units and accepts the bound', () => {
    show('a'.repeat(PREMISE_LIMIT - 2) + '\u{1F600}');
    expect(field()).toHaveAccessibleDescription(
      `${String(PREMISE_LIMIT)} / ${String(PREMISE_LIMIT)}`,
    );
    expect(field()).not.toHaveAttribute('aria-invalid');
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

  it('STW-11 reports the text exactly as typed', async () => {
    const onChange = vi.fn();
    show('', onChange);
    await userEvent.type(field(), ' ');
    expect(onChange).toHaveBeenCalledWith(' ');
  });

  it.todo(
    'STW-37 a prompt typed before sign-in is restored exactly after sign-in',
  );
});
