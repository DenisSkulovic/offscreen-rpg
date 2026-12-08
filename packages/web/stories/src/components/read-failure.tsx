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
  onRetry: () => void;
  retrying: boolean;
}>) {
  return (
    <Alert role="alert">
      <AlertTitle>{title}</AlertTitle>
      <AlertDescription>
        <p>{description}</p>
        <Button variant="outline" onClick={onRetry} disabled={retrying}>
          Try again
        </Button>
      </AlertDescription>
    </Alert>
  );
}
