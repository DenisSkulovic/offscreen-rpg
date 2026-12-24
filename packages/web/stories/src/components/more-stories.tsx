import { Button } from '@offscreen/design-system';
import { ReadFailure } from './read-failure';

/** A failed next page replaces Load more: its retry is the way on (STW-8). */
export function MoreStories({
  hasMore,
  failed,
  loading,
  busy,
  onRetry,
  onMore,
}: Readonly<{
  hasMore: boolean;
  failed: boolean;
  loading: boolean;
  /** Any read of the list is under way. */
  busy: boolean;
  onRetry: () => Promise<unknown>;
  onMore: () => Promise<unknown>;
}>) {
  if (failed) {
    return (
      <ReadFailure
        title="More stories could not be loaded"
        description="The list above is not complete."
        onRetry={onRetry}
        retrying={loading}
      />
    );
  }
  return hasMore ? (
    <Button
      variant="outline"
      onClick={() => {
        onMore().catch(() => undefined);
      }}
      disabled={busy}
    >
      {loading ? 'Loading more' : 'Load more'}
    </Button>
  ) : null;
}
