'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { catchError } from 'next/error';
import {
  Alert,
  AlertTitle,
  Loading,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { DocumentViewer } from '@offscreen/document-viewer';
import type { LibraryDocument } from '@offscreen/story-play/schemas';
import { useErrorReport } from '../hooks/use-error-report';

interface OpenDocumentProps {
  document: UseQueryResult<LibraryDocument>;
}

/** The open document region: one exact version, never refreshed because it cannot change. */
export function OpenDocument({ document }: OpenDocumentProps) {
  if (document.data) {
    const { path, versionId, text, content } = document.data;
    return (
      <section aria-labelledby="archive-document-title" className="space-y-4">
        <h2
          id="archive-document-title"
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
              state="ready"
            />
          </TextBoundary>
        ) : (
          <p>{CONTENT_NOTICE[content]}</p>
        )}
      </section>
    );
  }
  if (document.isError) {
    return (
      <ReadFailure
        title="The document could not be loaded."
        onRetry={document.refetch}
        retrying={document.isFetching}
      />
    );
  }
  return (
    <Loading label="Loading the document">
      <Skeleton className="h-64" />
    </Loading>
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
  <BrokenText error={error} />
));

function BrokenText({ error }: { error: unknown }) {
  useErrorReport(error);
  return (
    <Alert role="alert" variant="destructive">
      <AlertTitle>This version cannot be shown.</AlertTitle>
    </Alert>
  );
}
