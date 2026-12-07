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
  return (
    <label className="flex flex-wrap items-center gap-2">
      Publication
      <select
        className="rounded-md border bg-background px-2 py-1"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      >
        {/* A checkpoint the passage list does not return stays selected as itself. */}
        {publications.some((item) => item.id === value) ? null : (
          <option value={value}>Selected publication</option>
        )}
        {publications.map((item) => (
          <option key={item.id} value={item.id}>
            Passage {item.passageOrdinal} (publication {item.sequence})
          </option>
        ))}
      </select>
    </label>
  );
}
