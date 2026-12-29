import type { UseQueryResult } from '@tanstack/react-query';
import { Loading, FirstRead, Skeleton } from '@offscreen/design-system';
import type { LibraryHistory } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenedVersion } from '../address';
import { passageName } from '../passage-name';
import { SelectionLink } from './selection-link';

interface VersionHistoryProps {
  storyId: string;
  /** The passage the archive shows. */
  passage: number;
  open: OpenedVersion;
  history: UseQueryResult<LibraryHistory>;
}

/** The history region: the open document's versions up to the shown passage. */
export function VersionHistory(props: VersionHistoryProps) {
  return (
    <section aria-labelledby="archive-history-title" className="space-y-2">
      <h2 id="archive-history-title" className="font-semibold">
        Version history
      </h2>
      <VersionHistoryBody {...props} />
    </section>
  );
}

function VersionHistoryBody({
  storyId,
  passage: shown,
  open,
  history,
}: VersionHistoryProps) {
  // Tried again, a history that failed is not covered by the one as of the passage before.
  const isRetried = history.isPlaceholderData && history.errorUpdateCount > 0;
  if (history.data && !isRetried) {
    // Oldest first in the read; the list shows the newest first.
    const versions = history.data.toReversed();
    const isOnlyVersion = versions.every(
      ({ versionId }) => versionId === open.versionId,
    );
    return (
      <>
        {isOnlyVersion && <p>This document has no earlier versions.</p>}
        <ul className="space-y-1">
          {versions.map(({ versionId, passage }) => (
            <li key={versionId}>
              <SelectionLink
                href={archiveHref(storyId, {
                  passage,
                  open: { documentId: open.documentId, versionId },
                })}
                current={versionId === open.versionId}
              >
                Version from{' '}
                {passage === 0
                  ? 'the setup'
                  : passageName(passage).toLowerCase()}
              </SelectionLink>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <FirstRead
      key={`${String(shown)}:${open.documentId}`}
      failed={history.isError}
      title="The version history could not be loaded."
      onRetry={history.refetch}
      retrying={history.isFetching}
    >
      <Loading label="Loading the version history">
        <Skeleton className="h-12" />
      </Loading>
    </FirstRead>
  );
}
