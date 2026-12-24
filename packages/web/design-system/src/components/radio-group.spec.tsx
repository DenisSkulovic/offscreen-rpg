import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { focusOutline } from '../../test/fixtures/focus-outline';
import { Label } from './label';
import { RadioGroup, RadioGroupItem } from './radio-group';

describe('RadioGroup', () => {
  it('DS-20 selects exactly one option by value', async () => {
    const onValueChange = vi.fn();
    render(
      <RadioGroup onValueChange={onValueChange}>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="alpha" id="ff-alpha" />
          <Label htmlFor="ff-alpha">Alpha</Label>
        </div>
        <div className="flex items-center gap-2">
          <RadioGroupItem value="beta" id="ff-beta" />
          <Label htmlFor="ff-beta">Beta</Label>
        </div>
      </RadioGroup>,
    );
    await userEvent.click(screen.getByRole('radio', { name: 'Beta' }));
    expect(
      onValueChange.mock.calls[onValueChange.mock.calls.length - 1]?.[0],
    ).toBe('beta');
    expect(screen.getByRole('radio', { name: 'Beta' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Alpha' })).not.toBeChecked();

    await userEvent.click(screen.getByRole('radio', { name: 'Alpha' }));
    expect(
      onValueChange.mock.calls[onValueChange.mock.calls.length - 1]?.[0],
    ).toBe('alpha');
    expect(screen.getByRole('radio', { name: 'Alpha' })).toBeChecked();
    expect(screen.getByRole('radio', { name: 'Beta' })).not.toBeChecked();
  });
});

describe('Toggle control className', () => {
  it('DS-34 DS-22 applies a state-callback class to the item beside the focus outline', () => {
    render(
      <RadioGroup defaultValue="one">
        <RadioGroupItem
          value="one"
          aria-label="Dot"
          className={(state) => (state.checked ? 'dot-on' : 'dot-off')}
        />
      </RadioGroup>,
    );
    const targets = [
      [screen.getByRole('radio', { name: 'Dot' }), 'dot-on'],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});

describe('RadioGroup function className', () => {
  it('DS-34 gives a function className of the group the component state', () => {
    render(
      <RadioGroup aria-label="Group" className={() => 'group-mark'}>
        <RadioGroupItem value="one" aria-label="One" />
      </RadioGroup>,
    );
    expect(screen.getByRole('radiogroup', { name: 'Group' })).toHaveClass(
      'group-mark',
      'grid',
    );
  });
});
