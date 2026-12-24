import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { Loading, ReadFailure, Skeleton } from '@offscreen/design-system';
import type { LibraryPage } from '@offscreen/story-play/schemas';
import type { OpenedVersion } from '../address';
import { DocumentTree } from './document-tree';
import { NextPage } from './next-page';

interface DocumentListProps {
  storyId: string;
  passage: number;
  open: OpenedVersion | undefined;
  documents: UseInfiniteQueryResult<InfiniteData<LibraryPage>>;
}

/** The documents region: the passage's Library documents, never refreshed because they cannot change. */
export function DocumentList(props: DocumentListProps) {
  return (
    <nav aria-label="Documents" className="min-w-0 space-y-2">
      <h2 className="font-semibold">Documents</h2>
      <DocumentListBody {...props} />
    </nav>
  );
}

function DocumentListBody({ documents, ...props }: DocumentListProps) {
  if (documents.data) {
    const items = documents.data.pages.flatMap((page) => page.items);
    return (
      <>
        {items.length === 0 && !documents.hasNextPage ? (
          <p>
            There are no documents at this passage. The link above leads back to
            the story.
          </p>
        ) : (
          <DocumentTree documents={items} {...props} />
        )}
        <NextPage
          read={documents}
          label="More documents"
          failure="More documents could not be loaded."
        />
      </>
    );
  }
  if (documents.isError) {
    return (
      <ReadFailure
        title="The documents could not be loaded."
        onRetry={documents.refetch}
        retrying={documents.isFetching}
      />
    );
  }
  return (
    <Loading label="Loading the documents">
      <Skeleton className="h-40" />
    </Loading>
  );
}
