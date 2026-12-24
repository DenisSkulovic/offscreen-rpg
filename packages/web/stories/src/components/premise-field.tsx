import type { RefObject } from 'react';
import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Textarea,
} from '@offscreen/design-system';
import { PREMISE_LIMIT, premiseProblem } from '../premise';

interface PremiseFieldProps {
  ref: RefObject<HTMLTextAreaElement | null>;
  value: string;
  /** Begin was pressed: from then on a blank prompt is wrong. */
  checked: boolean;
  onChange: (patch: { premise: string }) => void;
}

/** The counter is in UTF-16 units; typing is never blocked. */
export function PremiseField({
  ref,
  value,
  checked,
  onChange,
}: PremiseFieldProps) {
  const problem = premiseProblem(value);
  const isShown = problem === 'too_long' || (problem === 'blank' && checked);
  return (
    <Field invalid={isShown}>
      <FieldLabel>What is your story about?</FieldLabel>
      <Textarea
        ref={ref}
        name="premise"
        dir="auto"
        className="min-h-40"
        value={value}
        onChange={(event) => {
          onChange({ premise: event.target.value });
        }}
      />
      <FieldDescription>
        {value.length} / {PREMISE_LIMIT}
      </FieldDescription>
      {isShown && (
        <FieldError>
          {problem === 'blank'
            ? 'Write what your story is about, then begin.'
            : 'This is too long to begin.'}
        </FieldError>
      )}
    </Field>
  );
}
