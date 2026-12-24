import { composeStories } from '@storybook/react-vite';
import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import * as comboboxStories from '../../stories/combobox.stories';
import { Field, FieldLabel } from './field';
import {
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from './combobox';

describe('ComboboxInput native props', () => {
  function renderInput(
    props: Partial<React.ComponentProps<typeof ComboboxInput>> = {},
  ) {
    return render(
      <Combobox items={['a', 'b']}>
        <ComboboxInput
          triggerLabel="Open list"
          clearLabel="Clear value"
          {...props}
        />
        <ComboboxContent>
          <ComboboxList>
            {(id: string) => (
              <ComboboxItem key={id} value={id}>
                {id}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>,
    );
  }

  it('DS-34 applies className to the input and groupClassName to the group', () => {
    renderInput({ id: 'ref', className: 'input-mark', groupClassName: 'w-56' });
    const input = screen.getByRole('combobox');
    expect(input).toHaveClass('input-mark');
    expect(input).toHaveAttribute('id', 'ref');
    expect(input.closest('[data-slot="input-group"]')).toHaveClass('w-56');
    expect(input.closest('[data-slot="input-group"]')).not.toHaveClass(
      'input-mark',
    );
  });

  it('DS-34 keeps the state callback className on the input', () => {
    renderInput({ className: () => 'from-callback' });
    expect(screen.getByRole('combobox')).toHaveClass('from-callback');
  });

  it('DS-34 DS-25 forwards ref and disabled to the native input and trigger', () => {
    const ref = createRef<HTMLInputElement>();
    renderInput({ ref, disabled: true });
    expect(ref.current).toBe(screen.getByRole('combobox'));
    expect(screen.getByRole('combobox')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Open list' })).toBeDisabled();
  });

  it('DS-27 DS-33 in a Field the label names the input, and the trigger keeps its own name', () => {
    render(
      <Field>
        <FieldLabel>Place</FieldLabel>
        <Combobox items={['a']}>
          <ComboboxInput id="own" triggerLabel="Open places" />
        </Combobox>
      </Field>,
    );
    const input = screen.getByRole('combobox', { name: 'Place' });
    expect(input).toHaveAttribute('id', 'own');
    expect(screen.getByText('Place')).toHaveAttribute('for', 'own');
    expect(screen.getByRole('button', { name: 'Open places' })).toBeVisible();
  });

  it('DS-27 refuses a missing or blank rendered control label', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {
      void 0;
    });
    expect(() => renderInput({ triggerLabel: '  ' })).toThrow(/triggerLabel/);
    expect(() => renderInput({ showClear: true, clearLabel: '' })).toThrow(
      /clearLabel/,
    );
    error.mockRestore();
  });
});

describe('Composite keyboard focus ownership', () => {
  it('DS-22 keeps ComboboxInput composed through the group control', () => {
    render(
      <Combobox items={['a']}>
        <ComboboxInput aria-label="Grouped combo" showTrigger={false} />
      </Combobox>,
    );
    const input = screen.getByRole('combobox', { name: 'Grouped combo' });
    expect(input).toHaveAttribute('data-slot', 'input-group-control');
    expect(input).toHaveClass('focus-visible:outline-none');
    expect(input).not.toHaveClass('focus-visible:outline-solid');
  });
});

const Comboboxes = composeStories(comboboxStories);

describe('Combobox stories', () => {
  it('DS-31 shows the combobox label while the value stays the ID, then clears', async () => {
    const user = userEvent.setup();
    render(<Comboboxes.Default />);
    const input = screen.getByRole('combobox', { name: 'Color' });
    await user.type(input, 'Blu');
    expect(
      screen.queryByRole('option', { name: 'Red' }),
    ).not.toBeInTheDocument();
    await user.click(await screen.findByRole('option', { name: 'Blue' }));
    expect(input).toHaveValue('Blue');
    const selected = screen.getByTestId('combobox-selected-id');
    expect(selected).toHaveTextContent('blue');
    await user.click(screen.getByRole('button', { name: 'Clear selection' }));
    expect(selected).toHaveTextContent('none');
    expect(input).toHaveValue('');
  });
});
