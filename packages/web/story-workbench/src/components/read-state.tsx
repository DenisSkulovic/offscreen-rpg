import {
  Alert,
  AlertAction,
  AlertTitle,
  Button,
} from '@offscreen/design-system';

/** A failed read. Whatever it showed before is hidden by the caller. */
export function ReadFailed({
  children,
  onRetry,
}: Readonly<{
  children: string;
  /** Reads again. Its rejection is handled here: the failure shows through the read. */
  onRetry: () => Promise<unknown>;
}>) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>{children}</AlertTitle>
      <AlertAction>
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            onRetry().catch(() => undefined);
          }}
        >
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
