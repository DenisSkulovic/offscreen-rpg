'use client';

import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import { type RefObject, useRef } from 'react';
import {
  Loading,
  FirstRead,
  NextPage,
  Skeleton,
} from '@offscreen/design-system';
import type { LibraryPage } from '@offscreen/story-play/schemas';
import type { OpenedVersion } from '../address';
import { DocumentTree } from './document-tree';

interface DocumentListProps {
  storyId: string;
  passage: number;
  open: OpenedVersion | undefined;
  documents: UseInfiniteQueryResult<InfiniteData<LibraryPage>>;
}

/** The documents region: the passage's Library documents, never refreshed because they cannot change. */
export function DocumentList(props: DocumentListProps) {
  const headingRef = useRef<HTMLHeadingElement>(null);
  return (
    // Where both do not fit side by side, an open document takes this place.
    <nav
      aria-label="Documents"
      className={
        props.open ? 'min-w-0 space-y-2 max-md:hidden' : 'min-w-0 space-y-2'
      }
    >
      <h2
        ref={headingRef}
        data-list-heading
        tabIndex={-1}
        className="font-semibold"
      >
        Documents
      </h2>
      <DocumentListBody headingRef={headingRef} {...props} />
    </nav>
  );
}

function DocumentListBody({
  documents,
  headingRef,
  ...props
}: DocumentListProps & { headingRef: RefObject<HTMLHeadingElement | null> }) {
  if (documents.data) {
    const items = documents.data.pages.flatMap((page) => page.items);
    return (
      <>
        {items.length === 0 && !documents.hasNextPage ? (
          <p>
            There are no documents to show at this passage. The link above leads
            back to the story.
          </p>
        ) : (
          <DocumentTree documents={items} {...props} />
        )}
        <NextPage
          read={documents}
          label="More documents"
          failure="More documents could not be loaded."
          listRef={headingRef}
        />
      </>
    );
  }
  return (
    <FirstRead
      key={props.passage}
      failed={documents.isError}
      title="The documents could not be loaded."
      onRetry={documents.refetch}
      retrying={documents.isFetching}
    >
      <Loading label="Loading the documents">
        <Skeleton className="h-40" />
      </Loading>
    </FirstRead>
  );
}
