import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { LibraryPage } from '@offscreen/story-play/schemas';
import type { OpenedVersion } from '../address';
import { readOnClick } from '../read-on-click';
import { DocumentTree } from './document-tree';
import { Loading, NextPage, ReadFailure } from './read-status';

export type Documents = UseInfiniteQueryResult<InfiniteData<LibraryPage>>;

/** The documents region: the passage's Library documents as a tree of their paths. */
export function DocumentList({
  storyId,
  passage,
  open,
  documents,
}: Readonly<{
  storyId: string;
  passage: number;
  open: OpenedVersion | undefined;
  documents: Documents;
}>) {
  return (
    <nav aria-label="Documents" className="min-w-0 space-y-2">
      <h2 className="font-semibold">Documents</h2>
      <DocumentListBody
        storyId={storyId}
        passage={passage}
        open={open}
        documents={documents}
      />
    </nav>
  );
}

function DocumentListBody({
  storyId,
  passage,
  open,
  documents,
}: Readonly<{
  storyId: string;
  passage: number;
  open: OpenedVersion | undefined;
  documents: Documents;
}>) {
  if (documents.isPending) {
    return <Loading label="Loading the documents" />;
  }
  if (documents.isError && !documents.isFetchNextPageError) {
    return (
      <ReadFailure
        title="The documents could not be read"
        onRetry={readOnClick(() => documents.refetch())}
        isRetrying={documents.isFetching}
      />
    );
  }
  const { pages } = documents.data;
  const items = pages.flatMap((page) => page.items);
  return (
    <>
      {items.length === 0 && !documents.hasNextPage ? (
        <p>
          There are no documents at this passage. The link above leads back to
          the story.
        </p>
      ) : (
        <DocumentTree
          storyId={storyId}
          passage={passage}
          open={open}
          documents={items}
        />
      )}
      <NextPage
        read={documents}
        label="More documents"
        failure="More documents could not be read"
      />
    </>
  );
}
