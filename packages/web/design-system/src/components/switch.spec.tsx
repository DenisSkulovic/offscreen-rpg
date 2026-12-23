import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { focusOutline } from '../../test/fixtures/focus-outline';
import { Switch } from './switch';

describe('Switch', () => {
  it('DS-34 DS-25 forwards ref and ignores interaction when disabled', async () => {
    const ref = createRef<HTMLButtonElement>();
    const onCheckedChange = vi.fn();
    render(
      <Switch
        ref={ref}
        disabled
        onCheckedChange={onCheckedChange}
        aria-label="Feature toggle"
      />,
    );
    const control = screen.getByRole('switch', { name: 'Feature toggle' });
    expect(ref.current).toBe(control);
    await userEvent.click(control);
    expect(onCheckedChange).not.toHaveBeenCalled();
  });
});

describe('Toggle control className', () => {
  it('DS-34 DS-22 applies a state-callback class beside the focus outline', () => {
    render(
      <Switch
        aria-label="Flip"
        className={(state) => (state.checked ? 'flip-on' : 'flip-off')}
      />,
    );
    const targets = [
      [screen.getByRole('switch', { name: 'Flip' }), 'flip-off'],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});
