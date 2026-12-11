/** Shown while the story's first view is read on the server, so the page is never blank. */
export default function Loading() {
  return (
    <main className="mx-auto max-w-prose p-4">
      <p role="status" className="text-muted-foreground">
        Loading the story…
      </p>
    </main>
  );
}
