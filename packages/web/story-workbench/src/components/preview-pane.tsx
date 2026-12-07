import type { DevConnection, Preview } from '../live/use-dev-events';

export function PreviewPane({
  connection,
  preview,
  unavailable,
}: Readonly<{
  connection: DevConnection;
  preview: Preview | undefined;
  unavailable: boolean;
}>) {
  return (
    <section aria-label="Live preview" className="space-y-2">
      <h2 className="font-semibold">Live preview (provisional)</h2>
      {connection !== 'live' || unavailable ? (
        <p role="status">The preview is unavailable.</p>
      ) : preview?.interrupted ? (
        <p role="status">The preview was interrupted.</p>
      ) : preview ? (
        <pre className="whitespace-pre-wrap">{preview.text}</pre>
      ) : (
        <p>No preview yet.</p>
      )}
    </section>
  );
}
