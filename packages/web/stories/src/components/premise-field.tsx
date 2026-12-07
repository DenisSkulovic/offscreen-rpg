export const PREMISE_LIMIT = 24_000;

/** The counter is in UTF-16 units; typing is never blocked. */
export function PremiseField({
  value,
  onChange,
}: Readonly<{ value: string; onChange: (value: string) => void }>) {
  const over = value.length > PREMISE_LIMIT;
  return (
    <div className="space-y-1">
      <label className="font-medium" htmlFor="premise">
        What is your story about?
      </label>
      <textarea
        id="premise"
        className="min-h-40 w-full rounded-lg border bg-background p-3"
        aria-describedby="premise-count"
        aria-invalid={over}
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      <p id="premise-count" className="text-sm">
        {value.length} / {PREMISE_LIMIT}
        {over ? ' - too long to begin' : ''}
      </p>
    </div>
  );
}
