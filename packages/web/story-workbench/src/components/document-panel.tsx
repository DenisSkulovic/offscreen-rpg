import { Button } from '@offscreen/design-system';
import type { PublicationChangesPage } from '@offscreen/story-play/schemas';
import type { ReactNode } from 'react';
import { ReadFailed } from './read-state';

const KIND_LABEL = {
  added: 'Added',
  removed: 'Removed',
  moved: 'Moved',
  changed: 'Changed',
} as const;

type CommittedProps = Readonly<{
  manifestLoading: boolean;
  manifestFailed: boolean;
  onRetryManifest: () => void;
  sequence: number | null;
  hasPublication: boolean;
  pages: readonly PublicationChangesPage[];
  loading: boolean;
  readFailed: boolean;
  onRetry: () => void;
  hasMore: boolean;
  onMore: () => void;
}>;

function committedPublicationStatus(
  props: CommittedProps,
): ReactNode | undefined {
  if (props.manifestLoading) {
    return <p>Loading the inspection manifest.</p>;
  }
  if (props.manifestFailed) {
    return (
      <ReadFailed onRetry={props.onRetryManifest}>
        The inspection manifest could not be read.
      </ReadFailed>
    );
  }
  if (!props.hasPublication) {
    return <p>This attempt has no publication: not applicable.</p>;
  }
  if (props.readFailed) {
    return (
      <ReadFailed onRetry={props.onRetry}>
        The committed changes could not be read.
      </ReadFailed>
    );
  }
  if (props.loading) {
    return <p>Loading committed changes.</p>;
  }
  if (props.pages.some((page) => page.state === 'unavailable')) {
    return <p>The committed changes are unavailable: corrupt record.</p>;
  }
  return undefined;
}

function CommittedPublicationBody({
  sequence,
  pages,
  hasMore,
  onMore,
}: Readonly<{
  sequence: number | null;
  pages: readonly PublicationChangesPage[];
  hasMore: boolean;
  onMore: () => void;
}>) {
  const changes = pages.flatMap((page) =>
    page.state === 'available' ? page.changes : [],
  );
  const first = pages[0];
  return (
    <>
      {first?.state === 'available' && (
        <p>
          Publication {sequence ?? first.sequence} · edition {first.baseEdition}{' '}
          to {first.edition} · {first.provenance}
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
  );
}

/** Committed paths and version ids of the selected publication. Plain text only. */
export function DocumentPanel(props: CommittedProps) {
  const status = committedPublicationStatus(props);
  return (
    <div className="space-y-2">
      <h2 className="font-semibold">Documents</h2>
      <section aria-labelledby="committed-changes" className="space-y-2">
        <h3 id="committed-changes" className="font-medium">
          Committed publication changes
        </h3>
        {status ?? (
          <CommittedPublicationBody
            sequence={props.sequence}
            pages={props.pages}
            hasMore={props.hasMore}
            onMore={props.onMore}
          />
        )}
      </section>
      <p>Working tree: unavailable (not disclosed by the inspection API).</p>
      <p>Document bodies: unavailable (not disclosed by the inspection API).</p>
      <p>Diffs: unavailable (not disclosed by the inspection API).</p>
    </div>
  );
}
