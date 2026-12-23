import type { UseQueryResult } from '@tanstack/react-query';
import { DocumentViewer } from '@offscreen/document-viewer';
import type { LibraryDocument } from '@offscreen/story-play/schemas';
import { readOnClick } from '../read-on-click';
import { ReadFailure, Loading } from './read-status';

const CONTENT_NOTICE = {
  erased: 'The text of this version was erased.',
  corrupt: 'The text of this version could not be read.',
} as const;

/** The media type is not in the read: a path ending in `.md` is Markdown, anything else is plain text. */
const isMarkdownPath = (path: string) => path.toLowerCase().endsWith('.md');

/** The open document region: one exact version. */
export function OpenDocument({
  document,
}: Readonly<{ document: UseQueryResult<LibraryDocument> }>) {
  if (document.isPending) {
    return <Loading label="Loading the document" />;
  }
  if (document.isError) {
    return (
      <ReadFailure
        title="This document could not be read"
        onRetry={readOnClick(() => document.refetch())}
        isRetrying={document.isFetching}
      />
    );
  }
  const { path, text, content } = document.data;
  return (
    <section aria-labelledby="archive-document-title" className="space-y-4">
      <h2
        id="archive-document-title"
        className="font-semibold [overflow-wrap:anywhere]"
      >
        {path}
      </h2>
      {content === 'present' ? (
        <DocumentViewer
          label="Document"
          headingLevel={2}
          body={text}
          mode={isMarkdownPath(path) ? 'markdown' : 'text'}
          state="ready"
        />
      ) : (
        <p role="status">{CONTENT_NOTICE[content]}</p>
      )}
    </section>
  );
}
