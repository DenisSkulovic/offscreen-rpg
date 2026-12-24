import {
  Alert,
  AlertDescription,
  AlertTitle,
  Button,
} from '@offscreen/design-system';

export function ReadFailure({
  title,
  description,
  onRetry,
  retrying,
}: Readonly<{
  title: string;
  description: string;
  /** Reads again. Its rejection is handled here: the failure shows through the read. */
  onRetry: () => Promise<unknown>;
  retrying: boolean;
}>) {
  return (
    <Alert role="alert">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{description}</p>
        <Button
          variant="outline"
          onClick={() => {
            onRetry().catch(() => undefined);
          }}
          disabled={retrying}
        >
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}
