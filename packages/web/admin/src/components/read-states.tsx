import { Button, Skeleton } from '@offscreen/design-system';

/** A first read in progress: announced, with a placeholder where the content will be. */
export function Loading({
  what,
  className,
}: {
  what: string;
  className: string;
}) {
  return (
    <div role="status">
      <span className="sr-only">Loading {what}…</span>
      <Skeleton aria-hidden className={className} />
    </div>
  );
}

export interface ReadFailureProps {
  what: string;
  /** Reads again; a failure shows on the screen through the query, not here. */
  onRetry: (options: { cancelRefetch: boolean }) => Promise<unknown>;
}

export function ReadFailure({ what, onRetry }: ReadFailureProps) {
  return (
    <div role="alert" className="space-y-2">
      <p>{what} could not be read right now.</p>
      <Button
        type="button"
        variant="outline"
        onClick={() => {
          // A click while the read is still in flight joins it instead of starting another.
          onRetry({ cancelRefetch: false }).catch(() => undefined);
        }}
      >
        Try again
      </Button>
    </div>
  );
}
