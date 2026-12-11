import type { UseQueryResult } from '@tanstack/react-query';
import { DocumentViewer } from '@offscreen/document-viewer';
import type { ArchiveDocument } from '@offscreen/story-play/schemas';
import { archiveHref, type OpenDocument as Opened } from '../address';
import type { Documents } from './document-list';
import { Loading, ReadFailure, readOnClick } from './read-status';
import { SelectionLink } from './selection-link';

const isMarkdownType = (mediaType: string) =>
  mediaType.split(';')[0]?.trim().toLowerCase() === 'text/markdown';

/**
 * The media type of the open version, from the documents already read. The document read does
 * not carry it, so a version outside the loaded pages renders as plain text.
 */
function mediaTypeOf(documents: Documents, open: Opened) {
  return documents.data?.pages
    .flatMap((page) => page.items)
    .find(
      (item) =>
        item.documentId === open.documentId &&
        item.versionId === open.versionId,
    )?.mediaType;
}

/** The open document region: one exact version, read in parts. */
export function OpenDocument({
  storyId,
  publicationId,
  open,
  document,
  documents,
}: Readonly<{
  storyId: string;
  publicationId: string;
  open: Opened;
  document: UseQueryResult<ArchiveDocument>;
  documents: Documents;
}>) {
  // The mode waits for the documents, so a Markdown body never flashes as text first.
  if (document.isPending || documents.isPending) {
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
  const mediaType = mediaTypeOf(documents, open);
  return (
    <DocumentPart
      part={document.data}
      isMarkdown={mediaType !== undefined && isMarkdownType(mediaType)}
      partHref={(start) =>
        archiveHref(storyId, { publicationId, open: { ...open, start } })
      }
    />
  );
}

/** One read part of the open version, with links to the beginning and the next part. */
function DocumentPart({
  part,
  isMarkdown,
  partHref,
}: Readonly<{
  part: ArchiveDocument;
  isMarkdown: boolean;
  partHref: (start: number) => string;
}>) {
  const isPartial = part.start > 0 || part.nextStart !== undefined;
  return (
    <section aria-labelledby="archive-document-title" className="space-y-4">
      <h2
        id="archive-document-title"
        className="font-semibold [overflow-wrap:anywhere]"
      >
        {part.path}
      </h2>
      <DocumentViewer
        label="Document"
        headingLevel={2}
        body={part.text}
        mode={isMarkdown ? 'markdown' : 'text'}
        state="ready"
        {...(isPartial && {
          range: {
            start: part.start,
            end: part.end,
            ...(part.nextStart !== undefined && { nextStart: part.nextStart }),
          },
        })}
      />
      <div className="flex flex-wrap gap-4">
        {part.start > 0 ? (
          <SelectionLink href={partHref(0)}>From the beginning</SelectionLink>
        ) : null}
        {part.nextStart === undefined ? null : (
          <SelectionLink href={partHref(part.nextStart)}>
            Next part
          </SelectionLink>
        )}
      </div>
    </section>
  );
}
