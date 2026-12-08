import type { WorkbenchAttempt } from '@offscreen/story-play/schemas';

const describe = (entry: WorkbenchAttempt) =>
  [
    entry.purpose,
    entry.attemptOrdinal === null
      ? 'no writer attempt (not applicable)'
      : `attempt ${entry.attemptOrdinal}`,
    entry.status,
    entry.publicationSequence === null
      ? null
      : `publication ${entry.publicationSequence}`,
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
  return (
    <label className="flex flex-wrap items-center gap-2">
      Attempt
      <select
        className="max-w-full rounded border p-1"
        value={value ?? ''}
        onChange={(event) => onChange(event.target.value)}
      >
        {!value && <option value="">No attempt selected</option>}
        {attempts.map((entry) => (
          <option
            key={entry.attemptId ?? entry.admissionId}
            value={entry.attemptId ?? entry.admissionId}
            disabled={!entry.attemptId}
          >
            {describe(entry)}
          </option>
        ))}
      </select>
    </label>
  );
}
