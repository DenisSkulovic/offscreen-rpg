'use client';

import type { Ref } from 'react';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Input,
} from '@offscreen/design-system';

interface ReasonFieldProps {
  value: string;
  invalid: boolean;
  disabled: boolean;
  ref?: Ref<HTMLInputElement>;
  onChange: (value: string) => void;
}

/** The reason every change needs (ADW-14, ADW-35). */
export function ReasonField({
  value,
  invalid,
  disabled,
  ref,
  onChange,
}: ReasonFieldProps) {
  return (
    <Field invalid={invalid} disabled={disabled}>
      <FieldLabel>Reason</FieldLabel>
      <Input
        ref={ref}
        name="reason"
        autoComplete="off"
        dir="auto"
        required
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription>Recorded with the change.</FieldDescription>
      {invalid && (
        <FieldError>Enter a reason: one short line of plain text.</FieldError>
      )}
    </Field>
  );
}
