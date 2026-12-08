import type { CatalogueTemplates } from '@offscreen/story-play/schemas';

type Template = CatalogueTemplates['items'][number];

export function TemplateSelect({
  templates,
  value,
  onSelect,
}: Readonly<{
  templates: Template[];
  value: string;
  onSelect: (template: Template | undefined) => void;
}>) {
  return (
    <label className="block space-y-1">
      <span className="font-medium">Template (optional)</span>
      <select
        className="w-full rounded-lg border bg-background p-2"
        value={value}
        onChange={(event) =>
          onSelect(templates.find(({ key }) => key === event.target.value))
        }
      >
        <option value="">None</option>
        {templates.map((template) => (
          <option key={template.key} value={template.key}>
            {template.title}
          </option>
        ))}
      </select>
    </label>
  );
}
