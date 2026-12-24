import type { UseQueryResult } from '@tanstack/react-query';
import type { LibraryHistory } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenedVersion } from '../address';
import { readOnClick } from '../read-on-click';
import { Loading, ReadFailure } from './read-status';
import { SelectionLink } from './selection-link';

type History = UseQueryResult<LibraryHistory>;

/** The history region: the open document's versions up to the shown passage, newest first. */
export function VersionHistory({
  storyId,
  open,
  history,
}: Readonly<{ storyId: string; open: OpenedVersion; history: History }>) {
  return (
    <section aria-labelledby="archive-history-title" className="space-y-2">
      <h2 id="archive-history-title" className="font-semibold">
        Version history
      </h2>
      <VersionHistoryBody storyId={storyId} open={open} history={history} />
    </section>
  );
}

function VersionHistoryBody({
  storyId,
  open,
  history,
}: Readonly<{ storyId: string; open: OpenedVersion; history: History }>) {
  if (history.isPending) {
    return <Loading label="Loading the version history" />;
  }
  if (history.isError) {
    return (
      <ReadFailure
        title="The version history could not be read"
        onRetry={readOnClick(() => history.refetch())}
        isRetrying={history.isFetching}
      />
    );
  }
  // Oldest first in the read; the list shows the newest first.
  const versions = history.data.toReversed();
  const hasEarlierVersions = versions.some(
    (version) => version.versionId !== open.versionId,
  );
  return (
    <>
      {hasEarlierVersions ? null : (
        <p>This document has no earlier versions.</p>
      )}
      <ul className="space-y-1">
        {versions.map((version) => (
          <li key={version.versionId}>
            <SelectionLink
              href={archiveHref(storyId, {
                passage: version.passage,
                open: {
                  documentId: open.documentId,
                  versionId: version.versionId,
                },
              })}
              isCurrent={version.versionId === open.versionId}
            >
              Version from passage {String(version.passage)}
            </SelectionLink>
          </li>
        ))}
      </ul>
    </>
  );
}
