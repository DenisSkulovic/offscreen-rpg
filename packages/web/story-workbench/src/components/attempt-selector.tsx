import { useId } from 'react';
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { WorkbenchAttempt } from '@offscreen/story-play/schemas';

const describe = (entry: WorkbenchAttempt) =>
  [
    entry.purpose,
    entry.attemptOrdinal === null
      ? 'no writer attempt (not applicable)'
      : `attempt ${String(entry.attemptOrdinal)}`,
    entry.status,
    entry.publicationSequence === null
      ? null
      : `publication ${String(entry.publicationSequence)}`,
  ]
    .filter(Boolean)
    .join(' · ');

export function AttemptSelector({
  attempts,
  value,
  onChange,
}: Readonly<{
  attempts: readonly WorkbenchAttempt[];
  value: string | undefined;
  onChange: (attemptId: string) => void;
}>) {
  const id = useId();
  const items = attempts.map((entry) => ({
    value: entry.attemptId ?? entry.admissionId,
    label: describe(entry),
    disabled: !entry.attemptId,
  }));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor={id}>Attempt</Label>
      <Select
        items={items}
        value={value ?? null}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id} className="max-w-full">
          <SelectValue placeholder="No attempt selected" />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem
              key={item.value}
              value={item.value}
              disabled={item.disabled}
            >
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
