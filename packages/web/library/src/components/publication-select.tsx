import { useId } from 'react';
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { Publication } from '@offscreen/story-play/schemas';

export function PublicationSelect({
  publications,
  value,
  onChange,
}: Readonly<{
  publications: readonly Publication[];
  value: string;
  onChange: (publicationId: string) => void;
}>) {
  const id = useId();
  const items = [
    // A checkpoint the passage list does not return stays selected as itself.
    ...(publications.some((item) => item.id === value)
      ? []
      : [{ value, label: 'Selected publication' }]),
    ...publications.map((item) => ({
      value: item.id,
      label: `Passage ${String(item.passageOrdinal)} (publication ${String(item.sequence)})`,
    })),
  ];
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Label htmlFor={id}>Publication</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          if (next !== null) {
            onChange(next);
          }
        }}
      >
        <SelectTrigger id={id}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}
