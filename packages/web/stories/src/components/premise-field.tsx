import { Label, Textarea } from '@offscreen/design-system';
import { STORY_LIMITS } from '@offscreen/stories/schemas';

/** The Stories bound on a Story Prompt, in UTF-16 code units. */
export const PREMISE_LIMIT = STORY_LIMITS.directionUnits;

/** The counter is in UTF-16 units; typing is never blocked. */
export function PremiseField({
  value,
  onChange,
}: Readonly<{ value: string; onChange: (value: string) => void }>) {
  const over = value.length > PREMISE_LIMIT;
  return (
    <div className="space-y-1">
      <Label htmlFor="premise">What is your story about?</Label>
      <Textarea
        id="premise"
        name="premise"
        className="min-h-40"
        aria-describedby="premise-count"
        aria-invalid={over}
        value={value}
        onChange={(event) => {
          onChange(event.target.value);
        }}
      />
      <p id="premise-count" className="text-sm">
        {value.length} / {PREMISE_LIMIT}
        {over ? ' - too long to begin' : ''}
      </p>
    </div>
  );
}
