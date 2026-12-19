import { useId } from 'react';
import { Label, RadioGroup, RadioGroupItem } from '@offscreen/design-system';
import type { CatalogueExperiences } from '@offscreen/story-play/renewal/schemas';

export function PreparedList({
  experiences,
  value,
  onChange,
}: Readonly<{
  experiences: CatalogueExperiences['items'];
  value: string;
  onChange: (key: string) => void;
}>) {
  const id = useId();
  if (experiences.length === 0) {
    return null;
  }
  const options = [
    { key: '', title: 'Write my own', summary: '' },
    ...experiences,
  ];
  return (
    <div className="space-y-2">
      <p id={id} className="font-medium">
        How to begin
      </p>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={(next: string) => {
          onChange(next);
        }}
      >
        {options.map(({ key, title, summary }) => (
          <div key={key} className="flex items-start gap-2">
            <RadioGroupItem id={`${id}-${key}`} value={key} />
            <Label htmlFor={`${id}-${key}`} className="block font-normal">
              {title}
              {summary ? (
                <span className="block text-sm">{summary}</span>
              ) : null}
            </Label>
          </div>
        ))}
      </RadioGroup>
    </div>
  );
}
