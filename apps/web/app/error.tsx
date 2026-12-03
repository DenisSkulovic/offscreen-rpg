'use client';

export default function RootError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main>
      <h1>Something went wrong</h1>
      <p>The application hit an unexpected error.</p>
      <button type="button" onClick={() => reset()}>
        Try again
      </button>
    </main>
  );
}