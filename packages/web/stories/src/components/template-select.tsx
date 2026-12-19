import { useId } from 'react';
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { CatalogueTemplates } from '@offscreen/story-play/renewal/schemas';

type Template = CatalogueTemplates['items'][number];

const NONE = '';

export function TemplateSelect({
  templates,
  value,
  onSelect,
}: Readonly<{
  templates: Template[];
  value: string;
  onSelect: (template: Template | undefined) => void;
}>) {
  const id = useId();
  const items = [
    { value: NONE, label: 'None' },
    ...templates.map((template) => ({
      value: template.key,
      label: template.title,
    })),
  ];
  return (
    <div className="space-y-1">
      <Label htmlFor={id}>Template (optional)</Label>
      <Select
        items={items}
        value={value}
        onValueChange={(next) => {
          onSelect(templates.find(({ key }) => key === next));
        }}
      >
        <SelectTrigger id={id} className="w-full">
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
