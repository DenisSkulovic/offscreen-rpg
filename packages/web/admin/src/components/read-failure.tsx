import { Button } from '@offscreen/design-system';

export type ReadFailureProps = { what: string; onRetry: () => void };

export function ReadFailure({ what, onRetry }: ReadFailureProps) {
  return (
    <div role="alert" className="space-y-2">
      <p>{what} could not be read right now.</p>
      <Button type="button" variant="outline" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}
