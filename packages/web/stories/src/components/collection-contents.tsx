'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import dynamic from 'next/dynamic';
import { type RefObject, useRef } from 'react';
import {
  Button,
  FirstRead,
  Loading,
  NextPage,
  Skeleton,
} from '@offscreen/design-system';
import type { DocumentSummaryDto } from '@offscreen/document-collections/schemas';
import { useWayBack } from '../hooks/use-way-back';
import { collectionDocumentsOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import type { EditionRef, ListedCollection } from '../start.types';
import { GoneNotice } from './gone-notice';

/** Only who reads a document loads what draws one: the Markdown code is heavy (WEB-71). */
const DocumentText = dynamic(
  async () => (await import('./document-text')).DocumentText,
  {
    loading: () => (
      <Loading label="Loading the document">
        <Skeleton className="h-40" />
      </Loading>
    ),
  },
);

interface CollectionContentsProps {
  ownerTag: string;
  collection: ListedCollection;
  onBack: () => void;
}

/** The documents of one collection, and the one of them being read; neither changes the form. */
export function CollectionContents({
  ownerTag,
  collection,
  onBack,
}: CollectionContentsProps) {
  const { opened, listRef, open, back } = useWayBack<DocumentSummaryDto>();
  return (
    <div className="flex min-h-0 flex-col">
      <div
        hidden={opened !== undefined}
        className="flex min-h-0 flex-col gap-2"
      >
        <Button variant="ghost" className="self-start" onClick={onBack}>
          Back to collections
        </Button>
        <div
          ref={listRef}
          tabIndex={-1}
          className="space-y-2 overflow-y-auto p-1"
        >
          <Heading text={collection.title} />
          <DocumentRows
            ownerTag={ownerTag}
            collection={collection}
            onOpen={open}
          />
        </div>
      </div>
      {opened && (
        <div className="flex min-h-0 flex-col gap-2">
          <Button variant="ghost" className="self-start" onClick={back}>
            Back to documents
          </Button>
          <div className="space-y-2 overflow-y-auto p-1">
            <Heading text={opened.title} />
            <DocumentText
              ownerTag={ownerTag}
              collection={collection}
              document={opened}
            />
          </div>
        </div>
      )}
    </div>
  );
}

const takeFocus = (heading: HTMLHeadingElement | null) => {
  heading?.focus();
};

/** Names what was just opened, and takes the focus there. */
function Heading({ text }: { text: string }) {
  return (
    <h3
      ref={takeFocus}
      tabIndex={-1}
      dir="auto"
      className="text-lg font-semibold wrap-anywhere"
    >
      {text}
    </h3>
  );
}

function DocumentRows({
  ownerTag,
  collection,
  onOpen,
}: {
  ownerTag: string;
  collection: EditionRef;
  onOpen: (document: DocumentSummaryDto, entry: HTMLElement) => void;
}) {
  const rowsRef = useRef<HTMLUListElement>(null);
  const pages = useInfiniteQuery(
    collectionDocumentsOptions(ownerTag, collection),
  );
  if (isNotAvailable(pages.error)) {
    return <GoneNotice text="This collection is no longer available." />;
  }
  if (!pages.data) {
    return (
      <FirstRead
        failed={pages.isError}
        title="The documents could not be loaded."
        onRetry={pages.refetch}
        retrying={pages.isFetching}
      >
        <Loading label="Loading the documents">
          <Skeleton className="h-40" />
        </Loading>
      </FirstRead>
    );
  }
  const documents = pages.data.pages.flatMap((page) => page.items);
  return (
    <>
      {documents.length === 0 && !pages.hasNextPage && (
        <p>There are no documents.</p>
      )}
      <Rows listRef={rowsRef} documents={documents} onOpen={onOpen} />
      <NextPage
        read={pages}
        label="More documents"
        failure="More documents could not be loaded. The list above is not complete."
        listRef={rowsRef}
      />
    </>
  );
}

function Rows({
  listRef,
  documents,
  onOpen,
}: {
  listRef: RefObject<HTMLUListElement | null>;
  documents: DocumentSummaryDto[];
  onOpen: (document: DocumentSummaryDto, entry: HTMLElement) => void;
}) {
  return (
    <ul
      ref={listRef}
      tabIndex={-1}
      aria-label="Documents"
      className="space-y-1"
    >
      {documents.map((document) => (
        <li key={document.documentId}>
          <Button
            variant="ghost"
            size="choice"
            className="w-full"
            onClick={(event) => {
              onOpen(document, event.currentTarget);
            }}
          >
            <span dir="auto">{document.title}</span>
          </Button>
        </li>
      ))}
    </ul>
  );
}
