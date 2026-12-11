import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import type { ArchivePage } from '@offscreen/story-play/schemas';
import type { OpenDocument } from '../address';
import { DocumentTree } from './document-tree';
import { Loading, NextPage, ReadFailure, readOnClick } from './read-status';

export type Documents = UseInfiniteQueryResult<InfiniteData<ArchivePage>>;

/** The documents region: the publication's committed documents as a tree of their paths. */
export function DocumentList({
  storyId,
  publicationId,
  open,
  documents,
}: Readonly<{
  storyId: string;
  publicationId: string;
  open: OpenDocument | undefined;
  documents: Documents;
}>) {
  return (
    <nav aria-label="Documents" className="min-w-0 space-y-2">
      <h2 className="font-semibold">Documents</h2>
      <DocumentListBody
        storyId={storyId}
        publicationId={publicationId}
        open={open}
        documents={documents}
      />
    </nav>
  );
}

function DocumentListBody({
  storyId,
  publicationId,
  open,
  documents,
}: Readonly<{
  storyId: string;
  publicationId: string;
  open: OpenDocument | undefined;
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
  const edition = pages[0]?.edition;
  return (
    <>
      {edition === undefined ? null : (
        <p className="text-sm text-muted-foreground">Exact edition {edition}</p>
      )}
      {items.length === 0 && !documents.hasNextPage ? (
        <p>
          There are no documents in this publication. The link above leads back
          to the story.
        </p>
      ) : (
        <DocumentTree
          storyId={storyId}
          publicationId={publicationId}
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
