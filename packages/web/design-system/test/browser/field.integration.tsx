import '../../.storybook/workshop.css';
import { cleanup, render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { userEvent } from 'vitest/browser';
import {
  Checkbox,
  Combobox,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
  Field,
  FieldDescription,
  FieldError,
  FieldItem,
  FieldLabel,
  FieldTitle,
  Input,
  InputGroup,
  InputGroupInput,
  RadioGroup,
  RadioGroupItem,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Switch,
  Textarea,
} from '../../src';

afterEach(cleanup);

const places = ['Harbor', 'Ferry'];

const kinds = [
  { kind: 'Input', role: 'textbox', control: <Input /> },
  { kind: 'Textarea', role: 'textbox', control: <Textarea /> },
  {
    kind: 'Input Group',
    role: 'textbox',
    control: (
      <InputGroup>
        <InputGroupInput />
      </InputGroup>
    ),
  },
  {
    kind: 'Select',
    role: 'combobox',
    control: (
      <Select items={places.map((value) => ({ value, label: value }))}>
        <SelectTrigger>
          <SelectValue placeholder="Pick one" />
        </SelectTrigger>
        <SelectContent>
          {places.map((place) => (
            <SelectItem key={place} value={place}>
              {place}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    ),
  },
  {
    kind: 'Combobox',
    role: 'combobox',
    control: (
      <Combobox items={places}>
        <ComboboxInput triggerLabel="Open places" clearLabel="Clear place" />
        <ComboboxContent>
          <ComboboxList>
            {(place: string) => (
              <ComboboxItem key={place} value={place}>
                {place}
              </ComboboxItem>
            )}
          </ComboboxList>
        </ComboboxContent>
      </Combobox>
    ),
  },
  { kind: 'Checkbox', role: 'checkbox', control: <Checkbox /> },
  { kind: 'Switch', role: 'switch', control: <Switch /> },
];

function Place({
  control,
  failed,
}: Readonly<{ control: ReactNode; failed: boolean }>) {
  return (
    <Field invalid={failed}>
      <FieldLabel>Place</FieldLabel>
      {control}
      <FieldDescription>Where it begins.</FieldDescription>
      {failed && <FieldError>Not open today.</FieldError>}
    </Field>
  );
}

describe('linked fields', () => {
  it.each(kinds)(
    'DS-33 DS-62 $kind is named, described, activated by its label and refused in place',
    async ({ kind, role, control }) => {
      const { rerender } = render(<Place control={control} failed={false} />);
      const found = screen.getByRole(role, { name: 'Place' });
      expect(found).toHaveAccessibleDescription('Where it begins.');
      expect(found).not.toHaveAttribute('aria-invalid');

      await userEvent.click(screen.getByText('Place'));
      if (kind === 'Select') {
        // A click on its label opens the list, as a click on the control does.
        expect(
          await screen.findByRole('option', { name: 'Ferry' }),
        ).toBeVisible();
        await userEvent.keyboard('{Escape}');
      }
      await expect.poll(() => document.activeElement).toBe(found);
      if (role === 'checkbox' || role === 'switch') {
        expect(found).toBeChecked();
      }

      rerender(<Place control={control} failed />);
      expect(screen.getByRole('alert')).toHaveTextContent('Not open today.');
      expect(found).toHaveFocus();
      expect(found).toHaveAttribute('aria-invalid', 'true');
      expect(found).toHaveAccessibleDescription(
        'Where it begins. Not open today.',
      );
    },
  );

  it('DS-61 DS-62 Radio Group is named and refused as a group, and each label chooses its option', async () => {
    render(
      <Field invalid>
        <FieldTitle>Place</FieldTitle>
        <RadioGroup>
          {places.map((place) => (
            <FieldItem key={place}>
              <RadioGroupItem value={place} />
              <FieldLabel>{place}</FieldLabel>
            </FieldItem>
          ))}
        </RadioGroup>
        <FieldError>Choose a place.</FieldError>
      </Field>,
    );
    const group = screen.getByRole('radiogroup', { name: 'Place' });
    expect(group).toHaveAttribute('aria-invalid', 'true');
    expect(group).toHaveAccessibleDescription('Choose a place.');
    await userEvent.click(screen.getByText('Ferry'));
    const ferry = screen.getByRole('radio', { name: 'Ferry' });
    expect(ferry).toBeChecked();
    ferry.focus();
    await userEvent.keyboard('{ArrowUp}');
    expect(screen.getByRole('radio', { name: 'Harbor' })).toBeChecked();
  });
});
