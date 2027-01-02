'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { catchError } from 'next/error';
// eslint-disable-next-line offscreen-web/feature-syntax -- measured as slow: drawing a long text takes a noticeable time (DrawnText)
import { memo, type MouseEvent, type Ref, useRef } from 'react';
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
import { GoneNotice } from './gone-notice';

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
    return <GoneNotice text="This document is no longer available." />;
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
      <DrawnDocument
        ref={textRef}
        text={text}
        isMarkdown={document.mediaType.startsWith('text/markdown')}
      />
      <NextPage
        read={parts}
        label="More of this document"
        failure="The rest of the document could not be loaded."
        listRef={textRef}
      />
    </>
  );
}

/** A text drawn inside a window: a defect or a link in it leaves the page as it is (STW-131, STW-132). */
export function DrawnDocument({
  text,
  isMarkdown,
  ref,
}: {
  text: string;
  isMarkdown: boolean;
  ref?: Ref<HTMLDivElement>;
}) {
  return (
    <div
      ref={ref}
      tabIndex={-1}
      onClickCapture={stayOnPage}
      onAuxClickCapture={stayOnPage}
    >
      <TextBoundary>
        <DrawnText text={text} isMarkdown={isMarkdown} />
      </TextBoundary>
    </div>
  );
}

/**
 * Drawn once for each text: reading and drawing a long one takes a noticeable part of a second, and
 * the states of the next part would each do it again.
 */
const DrawnText = memo(function DrawnText({
  text,
  isMarkdown,
}: {
  text: string;
  isMarkdown: boolean;
}) {
  return (
    <DocumentViewer
      label="Document"
      headingLevel={3}
      body={text}
      mode={isMarkdown ? 'markdown' : 'text'}
      state={text === '' ? 'empty' : 'ready'}
    />
  );
});

/** A link to a heading of the text goes there, and puts none of its words in the address (STW-132). */
function stayOnPage(event: MouseEvent<HTMLElement>) {
  const link =
    event.target instanceof Element
      ? event.target.closest('a[href^="#"]')
      : null;
  if (link) {
    event.preventDefault();
    const id = link.getAttribute('href')?.slice(1);
    // A heading's identifier holds no quote: the viewer makes it of letters, digits and hyphens.
    const heading = event.currentTarget.querySelector<HTMLElement>(
      `[id="${String(id)}"]`,
    );
    if (event.type === 'click' && heading) {
      heading.tabIndex = -1;
      heading.focus();
    }
  }
}

/** Keeps a defect in showing a text inside the window (STW-131). */
const TextBoundary = catchError((_props: object, { error }) => (
  <DefectNotice title="This document cannot be shown." error={error} />
));
