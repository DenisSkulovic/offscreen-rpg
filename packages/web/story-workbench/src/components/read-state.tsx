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
}: Readonly<{ children: string; onRetry: () => void }>) {
  return (
    <Alert variant="destructive" role="alert">
      <AlertTitle>{children}</AlertTitle>
      <AlertAction>
        <Button type="button" variant="outline" onClick={onRetry}>
          Try again
        </Button>
      </AlertAction>
    </Alert>
  );
}
