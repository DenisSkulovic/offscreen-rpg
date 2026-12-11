'use client';

import { Button } from '@offscreen/design-system';

export default function RootError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="mx-auto w-full max-w-xl space-y-4 px-4 py-8 sm:px-6 sm:py-12">
      <h1 className="text-2xl font-semibold">Something went wrong</h1>
      <p className="text-muted-foreground">
        The application hit an unexpected error.
      </p>
      {error.digest ? (
        <p className="text-muted-foreground">Reference: {error.digest}</p>
      ) : null}
      <Button
        type="button"
        onClick={() => {
          reset();
        }}
      >
        Try again
      </Button>
    </main>
  );
}
