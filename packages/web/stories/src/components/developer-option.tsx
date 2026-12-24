import { Checkbox, Field, FieldLabel } from '@offscreen/design-system';

/** A developer option, offered only where the server offers it. */
export function DeveloperOption({
  label,
  checked,
  onChange,
}: Readonly<{
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <Field orientation="horizontal">
      <Checkbox
        checked={checked}
        onCheckedChange={(next) => {
          onChange(next);
        }}
      />
      <FieldLabel>{label}</FieldLabel>
    </Field>
  );
}
