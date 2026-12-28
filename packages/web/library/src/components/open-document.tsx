'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { catchError } from 'next/error';
import type { Ref } from 'react';
import {
  DefectNotice,
  Loading,
  FirstRead,
  Skeleton,
} from '@offscreen/design-system';
import { DocumentViewer } from '@offscreen/document-viewer';
import type { LibraryDocument } from '@offscreen/story-play/schemas';

interface OpenDocumentProps {
  document: UseQueryResult<LibraryDocument>;
  headingRef?: Ref<HTMLHeadingElement>;
}

/** The open document region: one exact version, never refreshed because it cannot change. */
export function OpenDocument({ document, headingRef }: OpenDocumentProps) {
  if (document.data) {
    const { path, versionId, text, content } = document.data;
    return (
      <section aria-labelledby="archive-document-title" className="space-y-4">
        <h2
          id="archive-document-title"
          ref={headingRef}
          tabIndex={-1}
          dir="auto"
          className="font-semibold wrap-anywhere"
        >
          {path}
        </h2>
        {content === 'present' ? (
          <TextBoundary key={versionId}>
            <DocumentViewer
              label="Document"
              headingLevel={2}
              body={text}
              mode={isMarkdownPath(path) ? 'markdown' : 'text'}
              state={text === '' ? 'empty' : 'ready'}
            />
          </TextBoundary>
        ) : (
          <p>{CONTENT_NOTICE[content]}</p>
        )}
      </section>
    );
  }
  return (
    <FirstRead
      failed={document.isError}
      title="The document could not be loaded."
      onRetry={document.refetch}
      retrying={document.isFetching}
    >
      <Loading label="Loading the document">
        <Skeleton className="h-64" />
      </Loading>
    </FirstRead>
  );
}

const CONTENT_NOTICE = {
  erased: 'The text of this version was erased.',
  corrupt: 'The text of this version could not be read.',
} as const;

/** The media type is not in the read: a path ending in `.md` is Markdown, anything else is plain text. */
const isMarkdownPath = (path: string) => path.toLowerCase().endsWith('.md');

/** Keeps a defect in showing generated text inside its region (LW-24). */
const TextBoundary = catchError((_props: object, { error }) => (
  <DefectNotice title="This version cannot be shown." error={error} />
));
