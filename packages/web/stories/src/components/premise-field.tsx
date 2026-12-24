import {
  Field,
  FieldDescription,
  FieldError,
  FieldLabel,
  Textarea,
} from '@offscreen/design-system';
import { PREMISE_LIMIT } from '../premise';

/** The counter is in UTF-16 units; typing is never blocked. */
export function PremiseField({
  value,
  onChange,
}: Readonly<{ value: string; onChange: (value: string) => void }>) {
  const over = value.length > PREMISE_LIMIT;
  return (
    <Field invalid={over}>
      <FieldLabel>What is your story about?</FieldLabel>
      <Textarea
        name="premise"
        className="min-h-40"
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <FieldDescription>
        {value.length} / {PREMISE_LIMIT}
      </FieldDescription>
      {over && <FieldError>This is too long to begin.</FieldError>}
    </Field>
  );
}
