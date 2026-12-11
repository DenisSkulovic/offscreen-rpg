import type { ReactNode } from 'react';
import type { DevConnection, Preview } from '../live/use-dev-events';

function previewPaneContent(
  connection: DevConnection,
  preview: Preview | undefined,
  unavailable: boolean,
): ReactNode {
  if (connection !== 'live' || unavailable) {
    return <p role="status">The preview is unavailable.</p>;
  }
  if (preview?.interrupted) {
    return <p role="status">The preview was interrupted.</p>;
  }
  if (preview) {
    return <pre className="whitespace-pre-wrap">{preview.text}</pre>;
  }
  return <p>No preview yet.</p>;
}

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
    <section className="space-y-2">
      <h3 className="font-medium">Live preview (provisional)</h3>
      {previewPaneContent(connection, preview, unavailable)}
    </section>
  );
}
