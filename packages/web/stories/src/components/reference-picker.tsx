import { Button } from '@offscreen/design-system';

/** Disabled until the collections route exists; a story begins with no references. */
export function ReferencePicker() {
  return (
    <div className="space-y-1">
      <Button type="button" variant="outline" disabled>
        Add references
      </Button>
      <p className="text-sm">
        References are unavailable. You can begin without them.
      </p>
    </div>
  );
}
