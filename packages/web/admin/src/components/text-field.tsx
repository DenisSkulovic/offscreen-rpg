'use client';

import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
} from '@offscreen/design-system';

interface TextFieldProps {
  name: string;
  label: string;
  help: string;
  /** What is said when it cannot be sent. */
  problem: string;
  inputMode?: 'decimal';
  value: string;
  invalid: boolean;
  disabled?: boolean;
  onChange: (value: string) => void;
}

/** One line of text a change needs, never remembered by the browser. */
export function TextField({
  name,
  label,
  help,
  problem,
  inputMode,
  value,
  invalid,
  disabled,
  onChange,
}: TextFieldProps) {
  return (
    <Field invalid={invalid} disabled={disabled}>
      <FieldLabel>{label}</FieldLabel>
      <Input
        name={name}
        data-field={name}
        inputMode={inputMode}
        autoComplete="off"
        dir="auto"
        required
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription>{help}</FieldDescription>
      {invalid && <FieldError>{problem}</FieldError>}
    </Field>
  );
}

/** The reason every change needs (ADW-14, ADW-64). */
export const REASON = {
  name: 'reason',
  label: 'Reason',
  help: 'Recorded with the change.',
  problem: 'Enter a reason: one short line of plain text.',
};

/** The whole new limit (ADW-12, ADW-13). */
export const AMOUNT = {
  name: 'amount',
  label: 'New lifetime limit (USD)',
  help: 'The whole lifetime limit, not an amount to add.',
  problem: 'Enter a plain amount with at most 6 decimal places.',
  inputMode: 'decimal',
} as const;

/** Takes the operator to the field with this `data-field`. */
export function focusField(form: HTMLFormElement, name = '') {
  form.querySelector<HTMLElement>(`[data-field="${name}"]`)?.focus();
}
