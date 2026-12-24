import type { UseInfiniteQueryResult } from '@tanstack/react-query';
import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
} from '@offscreen/design-system';

/** A region that is still reading; `role="status"` announces it politely. */
export function Loading({ label }: Readonly<{ label: string }>) {
  return (
    <p role="status" aria-label={label} className="text-muted-foreground">
      {label}…
    </p>
  );
}

export function ReadFailure({
  title,
  onRetry,
  isRetrying,
}: Readonly<{
  title: string;
  /** Reads again. Its rejection is handled here: the failure shows through the read. */
  onRetry: () => Promise<unknown>;
  isRetrying: boolean;
}>) {
  return (
    <Alert role="alert" variant="destructive">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>This may be temporary.</p>
        <Button
          variant="outline"
          onClick={() => {
            onRetry().catch(() => undefined);
          }}
          disabled={isRetrying}
        >
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}

type PagedRead = Pick<
  UseInfiniteQueryResult,
  | 'hasNextPage'
  | 'isFetchingNextPage'
  | 'isFetchNextPageError'
  | 'fetchNextPage'
>;

/** Reads the next page only when the reader asks (LW-16). */
export function NextPage({
  read,
  label,
  failure,
}: Readonly<{ read: PagedRead; label: string; failure: string }>) {
  const readNext = () => read.fetchNextPage();
  if (read.isFetchNextPageError) {
    return (
      <ReadFailure
        title={failure}
        onRetry={readNext}
        isRetrying={read.isFetchingNextPage}
      />
    );
  }
  if (!read.hasNextPage) {
    return null;
  }
  return (
    <Button
      variant="outline"
      onClick={() => {
        readNext().catch(() => undefined);
      }}
      disabled={read.isFetchingNextPage}
    >
      {read.isFetchingNextPage ? 'Loading…' : label}
    </Button>
  );
}
