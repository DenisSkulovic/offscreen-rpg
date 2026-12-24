import type { UseQueryResult } from '@tanstack/react-query';
import { Loading, FirstRead, Skeleton } from '@offscreen/design-system';
import type { LibraryHistory } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenedVersion } from '../address';
import { SelectionLink } from './selection-link';

interface VersionHistoryProps {
  storyId: string;
  open: OpenedVersion;
  history: UseQueryResult<LibraryHistory>;
}

/** The history region: the open document's versions up to the shown passage, never refreshed because they cannot change. */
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

function VersionHistoryBody({ storyId, open, history }: VersionHistoryProps) {
  if (history.data) {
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
                Version from passage {String(passage)}
              </SelectionLink>
            </li>
          ))}
        </ul>
      </>
    );
  }
  return (
    <FirstRead
      key={open.documentId}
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
