import { createRef } from 'react';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { Button } from '../src/components/button';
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
