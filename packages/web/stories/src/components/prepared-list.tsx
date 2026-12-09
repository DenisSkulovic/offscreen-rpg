import type { CatalogueExperiences } from '@offscreen/story-play/schemas';

export function PreparedList({
  experiences,
  value,
  onChange,
}: Readonly<{
  experiences: CatalogueExperiences['items'];
  value: string;
  onChange: (key: string) => void;
}>) {
  if (experiences.length === 0) {
    return null;
  }
  const options = [
    { key: '', title: 'Write my own', summary: '' },
    ...experiences,
  ];
  return (
    <fieldset className="space-y-2">
      <legend className="font-medium">How to begin</legend>
      {options.map(({ key, title, summary }) => (
        <label key={key} className="flex gap-2">
          <input
            type="radio"
            name="experience"
            checked={value === key}
            onChange={() => onChange(key)}
          />
          <span>
            {title}
            {summary ? <span className="block text-sm">{summary}</span> : null}
          </span>
        </label>
      ))}
    </fieldset>
  );
}
