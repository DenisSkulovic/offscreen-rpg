import { Button } from '@offscreen/design-system';
import type { PublicationChangesPage } from '@offscreen/story-play/schemas';

const KIND_LABEL = {
  added: 'Added',
  removed: 'Removed',
  moved: 'Moved',
  changed: 'Changed',
} as const;

/** Committed paths and version ids of the selected publication. Plain text only. */
export function DocumentPanel({
  manifest,
  onRetryManifest,
  sequence,
  hasPublication,
  pages,
  loading,
  readFailed,
  onRetry,
  hasMore,
  onMore,
}: Readonly<{
  /** Whether the inspection manifest, which names the selected publication, has been read. */
  manifest: 'loading' | 'failed' | 'ready';
  onRetryManifest: () => void;
  sequence: number | null;
  hasPublication: boolean;
  pages: readonly PublicationChangesPage[];
  loading: boolean;
  readFailed: boolean;
  onRetry: () => void;
  hasMore: boolean;
  onMore: () => void;
}>) {
  const corrupt = pages.some((page) => page.state === 'unavailable');
  const changes = pages.flatMap((page) =>
    page.state === 'available' ? page.changes : [],
  );
  const first = pages[0];
  return (
    <div className="space-y-2">
      <h2 className="font-semibold">Documents</h2>
      <section aria-labelledby="committed-changes" className="space-y-2">
        <h3 id="committed-changes" className="font-medium">
          Committed publication changes
        </h3>
        {manifest === 'loading' ? (
          <p>Loading the inspection manifest.</p>
        ) : manifest === 'failed' ? (
          <>
            <p>The inspection manifest could not be read.</p>
            <Button type="button" onClick={onRetryManifest}>
              Retry
            </Button>
          </>
        ) : !hasPublication ? (
          <p>This attempt has no publication: not applicable.</p>
        ) : readFailed ? (
          <>
            <p>The committed changes could not be read.</p>
            <Button type="button" onClick={onRetry}>
              Retry
            </Button>
          </>
        ) : loading ? (
          <p>Loading committed changes.</p>
        ) : corrupt ? (
          <p>The committed changes are unavailable: corrupt record.</p>
        ) : (
          <>
            {first?.state === 'available' && (
              <p>
                Publication {sequence ?? first.sequence} · edition{' '}
                {first.baseEdition} to {first.edition} · {first.provenance}
              </p>
            )}
            {changes.length === 0 ? (
              <p>No document changed in this publication.</p>
            ) : (
              <ul>
                {changes.map((change) => (
                  <li key={change.documentId}>
                    {KIND_LABEL[change.kind]}
                    {change.role ? ` (${change.role})` : ''} ·{' '}
                    {change.before &&
                      `${change.before.path} (${change.before.versionId})`}
                    {change.before && change.after && ' → '}
                    {change.after &&
                      `${change.after.path} (${change.after.versionId})`}
                  </li>
                ))}
              </ul>
            )}
            {hasMore && (
              <Button type="button" variant="outline" onClick={onMore}>
                Load more changes
              </Button>
            )}
          </>
        )}
      </section>
      <p>Working tree: unavailable.</p>
      <p>Exact document body: unavailable.</p>
      <p>Diff: unavailable.</p>
    </div>
  );
}
