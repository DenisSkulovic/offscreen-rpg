import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { ArchiveHistory } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenDocument } from '../address';
import { Loading, NextPage, ReadFailure, readOnClick } from './read-status';
import { SelectionLink } from './selection-link';

type History = UseInfiniteQueryResult<InfiniteData<ArchiveHistory>>;

/** The history region: the open document's versions up to the shown publication, newest first. */
export function VersionHistory({
  storyId,
  open,
  history,
}: Readonly<{ storyId: string; open: OpenDocument; history: History }>) {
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
}: Readonly<{ storyId: string; open: OpenDocument; history: History }>) {
  if (history.isPending) {
    return <Loading label="Loading the version history" />;
  }
  if (history.isError && !history.isFetchNextPageError) {
    return (
      <ReadFailure
        title="The version history could not be read"
        onRetry={readOnClick(() => history.refetch())}
        isRetrying={history.isFetching}
      />
    );
  }
  const versions = history.data.pages.flatMap((page) => page.versions);
  const hasEarlierVersions =
    history.hasNextPage ||
    versions.some((version) => version.versionId !== open.versionId);
  return (
    <>
      {hasEarlierVersions ? null : (
        <p>This document has no earlier versions.</p>
      )}
      <ul className="space-y-1">
        {versions.map((version) => (
          <li key={`${version.versionId}:${String(version.fromEdition)}`}>
            <SelectionLink
              href={archiveHref(storyId, {
                publicationId: version.publicationId,
                open: {
                  documentId: open.documentId,
                  versionId: version.versionId,
                  start: 0,
                },
              })}
              isCurrent={version.versionId === open.versionId}
            >
              Edition {String(version.fromEdition)}: {version.path}
            </SelectionLink>
          </li>
        ))}
      </ul>
      <NextPage
        read={history}
        label="Older versions"
        failure="Older versions could not be read"
      />
    </>
  );
}
