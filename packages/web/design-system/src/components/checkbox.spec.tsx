import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { focusOutline } from '../../test/fixtures/focus-outline';
import { Checkbox } from './checkbox';
import { Label } from './label';

describe('Checkbox', () => {
  it('DS-20 associates a label and reflects checked and unchecked states', async () => {
    const onCheckedChange = vi.fn();
    render(
      <>
        <Checkbox id="ff-agree" onCheckedChange={onCheckedChange} />
        <Label htmlFor="ff-agree">Agree</Label>
      </>,
    );
    const control = screen.getByRole('checkbox', { name: 'Agree' });
    expect(control).toHaveAttribute('data-slot', 'checkbox');
    expect(control).not.toBeChecked();

    await userEvent.click(control);
    expect(control).toBeChecked();
    expect(onCheckedChange).toHaveBeenCalled();

    await userEvent.click(control);
    expect(control).not.toBeChecked();
  });

  it('DS-25 does not toggle when disabled and exposes aria-disabled', async () => {
    const onCheckedChange = vi.fn();
    render(
      <>
        <Checkbox id="ff-locked" disabled onCheckedChange={onCheckedChange} />
        <Label htmlFor="ff-locked">Locked</Label>
      </>,
    );
    const control = screen.getByRole('checkbox', { name: 'Locked' });
    expect(control).toHaveAttribute('aria-disabled', 'true');
    await userEvent.click(control);
    await userEvent.click(control);
    expect(onCheckedChange).not.toHaveBeenCalled();
    expect(control).not.toBeChecked();
  });
});

describe('Toggle control className', () => {
  it('DS-34 DS-22 applies string and state-callback classes beside the focus outline', () => {
    render(
      <>
        <Checkbox
          aria-label="Box"
          defaultChecked
          className={(state) => (state.checked ? 'box-on' : 'box-off')}
        />
        <Checkbox aria-label="Plain box" className="string-mark" />
      </>,
    );
    const targets = [
      [screen.getByRole('checkbox', { name: 'Box' }), 'box-on'],
      [screen.getByRole('checkbox', { name: 'Plain box' }), 'string-mark'],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});
