import { Checkbox, Label } from '@offscreen/design-system';

/** A developer option, offered only where the server offers it. */
export function DeveloperOption({
  id,
  label,
  checked,
  onChange,
}: Readonly<{
  id: string;
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        checked={checked}
        onCheckedChange={(next) => {
          onChange(next);
        }}
      />
      <Label htmlFor={id}>{label}</Label>
    </div>
  );
}
