'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { catchError } from 'next/error';
import { useRef } from 'react';
import {
  DefectNotice,
  FirstRead,
  Loading,
  NextPage,
  Skeleton,
} from '@offscreen/design-system';
import type { DocumentSummaryDto } from '@offscreen/document-collections/schemas';
import { DocumentViewer } from '@offscreen/document-viewer';
import { collectionDocumentOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import type { EditionRef } from '../start.types';

interface DocumentTextProps {
  ownerTag: string;
  collection: EditionRef;
  document: DocumentSummaryDto;
}

/** The text of one listed version, continued on request when longer than one read (STW-50). */
export function DocumentText({
  ownerTag,
  collection,
  document,
}: DocumentTextProps) {
  const textRef = useRef<HTMLDivElement>(null);
  const parts = useInfiniteQuery(
    collectionDocumentOptions(ownerTag, collection, document),
  );
  if (isNotAvailable(parts.error)) {
    return <p role="status">This document is no longer available.</p>;
  }
  if (!parts.data) {
    return (
      <FirstRead
        failed={parts.isError}
        title="The document could not be loaded."
        onRetry={parts.refetch}
        retrying={parts.isFetching}
      >
        <Loading label="Loading the document">
          <Skeleton className="h-40" />
        </Loading>
      </FirstRead>
    );
  }
  const text = parts.data.pages.map((part) => part.text).join('');
  return (
    <>
      {/* Takes the focus when the last part takes its button away, without scrolling back up. */}
      <div ref={textRef} tabIndex={-1}>
        <TextBoundary>
          <DocumentViewer
            label="Document"
            headingLevel={3}
            body={text}
            mode={
              document.mediaType.startsWith('text/markdown')
                ? 'markdown'
                : 'text'
            }
            state={text === '' ? 'empty' : 'ready'}
          />
        </TextBoundary>
      </div>
      <NextPage
        read={parts}
        label="More of this document"
        failure="The rest of the document could not be loaded."
        listRef={textRef}
      />
    </>
  );
}

/** Keeps a defect in showing a text inside the window (STW-131). */
const TextBoundary = catchError((_props: object, { error }) => (
  <DefectNotice title="This document cannot be shown." error={error} />
));
