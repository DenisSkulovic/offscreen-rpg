import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../src/components/button';
import {
  Combobox,
  ComboboxChips,
  ComboboxChipsInput,
  ComboboxContent,
  ComboboxInput,
  ComboboxItem,
  ComboboxList,
} from '../src/components/combobox';
import {
  InputGroup,
  InputGroupButton,
  InputGroupInput,
  InputGroupTextarea,
} from '../src/components/input-group';
import { Select, SelectTrigger } from '../src/components/select';
import { Textarea } from '../src/components/textarea';
import { Field, FieldError, FieldLabel } from '../src/components/field';
import { Input } from '../src/components/input';
import { Label } from '../src/components/label';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../src/components/table';

describe('Labelled input', () => {
  it('associates Label htmlFor with Input id for getByLabelText', () => {
    render(
      <>
        <Label htmlFor="core-name">Name</Label>
        <Input id="core-name" />
      </>,
    );
    expect(screen.getByLabelText('Name')).toHaveAttribute('id', 'core-name');
    expect(screen.getByLabelText('Name')).toHaveAttribute('data-slot', 'input');
  });
});

describe('Field error', () => {
  it('shows FieldError text and respects caller-set aria-invalid on the control', () => {
    render(
      <Field data-invalid="true">
        <FieldLabel htmlFor="core-code">Code</FieldLabel>
        <Input id="core-code" aria-invalid defaultValue="bad" />
        <FieldError>Enter a valid code.</FieldError>
      </Field>,
    );
    const control = screen.getByLabelText('Code');
    expect(screen.getByRole('alert')).toHaveTextContent('Enter a valid code.');
    expect(control).toHaveAttribute('aria-invalid', 'true');
  });

  it('renders a single message from the errors prop', () => {
    render(
      <Field>
        <FieldLabel htmlFor="core-email">Email</FieldLabel>
        <Input id="core-email" aria-invalid />
        <FieldError errors={[{ message: 'Invalid email.' }]} />
      </Field>,
    );
    expect(screen.getByText('Invalid email.')).toBeVisible();
    expect(screen.getByLabelText('Email')).toHaveAttribute(
      'aria-invalid',
      'true',
    );
  });
});

describe('Input', () => {
  it('forwards ref to the native input and calls onChange when typing', async () => {
    const ref = createRef<HTMLInputElement>();
    const onChange = vi.fn();
    render(<Input ref={ref} onChange={onChange} aria-label="Ref target" />);
    const input = screen.getByLabelText('Ref target');
    expect(ref.current).toBe(input);
    expect(input.tagName).toBe('INPUT');

    await userEvent.type(input, 'x');
    expect(onChange).toHaveBeenCalled();
    const lastEvent = onChange.mock.calls[onChange.mock.calls.length - 1]?.[0];
    expect(lastEvent?.target?.value).toBe('x');
  });
});

describe('Button', () => {
  it('ignores clicks while disabled, including pending represented as disabled', async () => {
    const onClick = vi.fn();
    render(
      <Button disabled onClick={onClick}>
        Pending
      </Button>,
    );
    const button = screen.getByRole('button', { name: 'Pending' });
    expect(button).toBeDisabled();
    await userEvent.click(button);
    await userEvent.click(button);
    expect(onClick).not.toHaveBeenCalled();
  });
});

describe('Table', () => {
  it('renders static table markup with header and body text', () => {
    render(
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead>Name</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          <TableRow>
            <TableCell>Alice</TableCell>
          </TableRow>
        </TableBody>
      </Table>,
    );
    const table = screen.getByRole('table');
    expect(table).toHaveAttribute('data-slot', 'table');
    expect(screen.getByText('Name').tagName).toBe('TH');
    expect(screen.getByText('Alice').tagName).toBe('TD');
    expect(table.querySelector('thead')).toBeTruthy();
    expect(table.querySelector('tbody')).toBeTruthy();
    expect(table.querySelector('tr')).toBeTruthy();
  });
});

describe('core control exports', () => {
  it('exposes named components as functions', () => {
    expect(typeof Button).toBe('function');
    expect(typeof Input).toBe('function');
    expect(typeof Label).toBe('function');
    expect(typeof Field).toBe('function');
    expect(typeof FieldLabel).toBe('function');
    expect(typeof FieldError).toBe('function');
    expect(typeof Table).toBe('function');
    expect(typeof TableHeader).toBe('function');
    expect(typeof TableBody).toBe('function');
    expect(typeof TableRow).toBe('function');
    expect(typeof TableHead).toBe('function');
    expect(typeof TableCell).toBe('function');
  });
});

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

  it('applies className to the input and groupClassName to the group', () => {
    renderInput({ id: 'ref', className: 'input-mark', groupClassName: 'w-56' });
    const input = screen.getByRole('combobox');
    expect(input).toHaveClass('input-mark');
    expect(input).toHaveAttribute('id', 'ref');
    expect(input.closest('[data-slot="input-group"]')).toHaveClass('w-56');
    expect(input.closest('[data-slot="input-group"]')).not.toHaveClass(
      'input-mark',
    );
  });

  it('keeps the state callback className on the input', () => {
    renderInput({ className: () => 'from-callback' });
    expect(screen.getByRole('combobox')).toHaveClass('from-callback');
  });

  it('forwards ref and disabled to the native input and trigger', () => {
    const ref = createRef<HTMLInputElement>();
    renderInput({ ref, disabled: true });
    expect(ref.current).toBe(screen.getByRole('combobox'));
    expect(screen.getByRole('combobox')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Open list' })).toBeDisabled();
  });

  it('refuses a missing or blank rendered control label', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(() => renderInput({ triggerLabel: '  ' })).toThrow(/triggerLabel/);
    expect(() => renderInput({ showClear: true, clearLabel: '' })).toThrow(
      /clearLabel/,
    );
    error.mockRestore();
  });
});

describe('InputGroupButton className', () => {
  it('applies string and state-callback classes and forwards ref and events', async () => {
    const onClick = vi.fn();
    const ref = createRef<HTMLButtonElement>();
    render(
      <InputGroup>
        <InputGroupButton ref={ref} className="string-mark" onClick={onClick}>
          One
        </InputGroupButton>
        <InputGroupButton className={() => 'callback-mark'}>
          Two
        </InputGroupButton>
        <InputGroupButton disabled onClick={onClick}>
          Three
        </InputGroupButton>
      </InputGroup>,
    );
    expect(screen.getByRole('button', { name: 'One' })).toHaveClass(
      'string-mark',
    );
    expect(ref.current).toBe(screen.getByRole('button', { name: 'One' }));
    expect(screen.getByRole('button', { name: 'Two' })).toHaveClass(
      'callback-mark',
    );
    await userEvent.click(screen.getByRole('button', { name: 'One' }));
    await userEvent.click(screen.getByRole('button', { name: 'Three' }));
    expect(onClick).toHaveBeenCalledTimes(1);
  });
});

const focusOutline = [
  'focus-visible:outline-solid',
  'focus-visible:outline-2',
  'focus-visible:outline-ring',
  'focus-visible:outline-offset-2',
];

describe('Standalone keyboard focus outline', () => {
  it('survives ordinary and state-callback className on the focus target', () => {
    render(
      <>
        <Input aria-label="Plain" className="string-mark" />
        <Input aria-label="Stateful" className={() => 'callback-mark'} />
        <Textarea aria-label="Notes" className="string-mark" />
        <Select>
          <SelectTrigger aria-label="Pick" className="string-mark" />
        </Select>
        <Select>
          <SelectTrigger
            aria-label="Pick stateful"
            className={() => 'callback-mark'}
          />
        </Select>
      </>,
    );
    const targets = [
      [screen.getByLabelText('Plain'), 'string-mark'],
      [screen.getByLabelText('Stateful'), 'callback-mark'],
      [screen.getByLabelText('Notes'), 'string-mark'],
      [screen.getByRole('combobox', { name: 'Pick' }), 'string-mark'],
      [
        screen.getByRole('combobox', { name: 'Pick stateful' }),
        'callback-mark',
      ],
    ] as const;
    for (const [target, mark] of targets) {
      expect(target).toHaveClass(mark, ...focusOutline);
      expect(target).not.toHaveClass('outline-none');
    }
  });
});

describe('Composite keyboard focus ownership', () => {
  const wrapperOutline = (slot: string) =>
    ['outline-solid', 'outline-2', 'outline-ring', 'outline-offset-2'].map(
      (utility) => `has-[[data-slot=${slot}]:focus-visible]:${utility}`,
    );

  it('draws the outline on InputGroup and not on its inner control', () => {
    render(
      <InputGroup>
        <InputGroupInput aria-label="Grouped" />
        <InputGroupTextarea aria-label="Grouped notes" />
        <InputGroupButton>Addon</InputGroupButton>
      </InputGroup>,
    );
    expect(screen.getByRole('group')).toHaveClass(
      ...wrapperOutline('input-group-control'),
    );
    for (const name of ['Grouped', 'Grouped notes']) {
      const control = screen.getByLabelText(name);
      expect(control).toHaveAttribute('data-slot', 'input-group-control');
      expect(control).toHaveClass('focus-visible:outline-none');
      expect(control).not.toHaveClass('focus-visible:outline-solid');
    }
    expect(screen.getByRole('button', { name: 'Addon' })).not.toHaveClass(
      'focus-visible:outline-none',
    );
  });

  it('keeps ComboboxInput composed through the group control', () => {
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

  it('draws the chips outline on the wrapper for its chip input', () => {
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
});
