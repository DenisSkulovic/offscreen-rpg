/** Shown while the archive's first view is read on the server, so the page is never blank. */
export default function Loading() {
  return (
    <main className="mx-auto w-full max-w-5xl px-4 py-8">
      <p role="status" className="text-muted-foreground">
        Loading the archive…
      </p>
    </main>
  );
}
