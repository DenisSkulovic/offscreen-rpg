import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { DeveloperOption } from './developer-option';

describe('DeveloperOption', () => {
  it('STW-48 STW-29 is a labelled checkbox that reports what it is turned to, from pointer and keyboard', async () => {
    const onChange = vi.fn();
    const user = userEvent.setup();
    render(
      <DeveloperOption
        id="scripted"
        label="Scripted run (developer)"
        checked={false}
        onChange={onChange}
      />,
    );
    const box = screen.getByRole('checkbox', {
      name: 'Scripted run (developer)',
    });
    expect(box).not.toBeChecked();
    await user.click(box);
    await user.keyboard(' ');
    expect(onChange.mock.calls).toEqual([[true], [true]]);
  });
});
