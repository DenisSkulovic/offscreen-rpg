import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { wrapperOutline } from '../../test/fixtures/focus-outline';
import { Combobox } from './combobox';
import {
  ComboboxChip,
  ComboboxChips,
  ComboboxChipsInput,
} from './combobox-chips';

describe('Combobox chips', () => {
  it('DS-22 draws the chips outline on the wrapper for its chip input', () => {
    render(
      <Combobox items={['a']} multiple>
        <ComboboxChips>
          <ComboboxChipsInput aria-label="Chips" />
        </ComboboxChips>
      </Combobox>,
    );
    const input = screen.getByRole('combobox', { name: 'Chips' });
    expect(input).toHaveAttribute('data-slot', 'combobox-chip-input');
    expect(input.closest('[data-slot="combobox-chips"]')).toHaveClass(
      ...wrapperOutline('combobox-chip-input'),
    );
  });

  it('DS-27 refuses a chip remove control without a name', () => {
    expect(() =>
      render(
        <Combobox multiple>
          <ComboboxChips>
            <ComboboxChip removeLabel=" ">a</ComboboxChip>
          </ComboboxChips>
        </Combobox>,
      ),
    ).toThrow('removeLabel is required');
  });
});
