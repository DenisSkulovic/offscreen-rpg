'use client';

import {
  type DehydratedState,
  HydrationBoundary,
  useInfiniteQuery,
  useQuery,
} from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { useEffect } from 'react';
import {
  type ArchiveAddress,
  archiveHref,
  type OpenDocument as Opened,
  readArchiveAddress,
  storyHref,
} from '../address';
import { DocumentList } from '../components/document-list';
import { NotAvailable } from '../components/not-available';
import { OpenDocument } from '../components/open-document';
import { PublicationPicker } from '../components/publication-picker';
import { Loading, ReadFailure, readOnClick } from '../components/read-status';
import { TEXT_LINK } from '../components/text-link';
import { VersionHistory } from '../components/version-history';
import {
  browserArchive,
  documentOptions,
  documentsOptions,
  historyOptions,
  isUnavailable,
  latestPublicationOptions,
  publicationsOptions,
  type StoryArchive,
} from '../queries';

export interface ArchiveScreenProps {
  storyId: string;
  ownerTag: string;
  /** The first view as the server read it (`loadArchive` from `@offscreen/library-web/server`). */
  initial?: DehydratedState;
}

/** The selection lives in the address; every region reads what it shows from it. */
export function ArchiveScreen({
  storyId,
  ownerTag,
  initial,
}: ArchiveScreenProps) {
  const archive = browserArchive(storyId, ownerTag);
  const address = readArchiveAddress(useSearchParams());
  return (
    <HydrationBoundary state={initial}>
      <main className="mx-auto w-full max-w-5xl min-w-0 space-y-6 p-4">
        <h1 className="text-xl font-semibold">Archive</h1>
        <nav aria-label="Story">
          <Link href={storyHref(storyId)} className={TEXT_LINK}>
            Back to the story
          </Link>
        </nav>
        <ArchiveContent archive={archive} address={address} />
      </main>
    </HydrationBoundary>
  );
}

function ArchiveContent({
  archive,
  address,
}: Readonly<{ archive: StoryArchive; address: ArchiveAddress }>) {
  switch (address.kind) {
    case 'invalid':
      return <NotAvailable storyId={archive.storyId} offersLatest />;
    case 'latest':
      return <LatestPublication archive={archive} />;
    case 'publication':
      return (
        <PublicationArchive
          archive={archive}
          publicationId={address.publicationId}
          open={address.open}
        />
      );
    default: {
      const unreachable: never = address;
      return unreachable;
    }
  }
}

/**
 * Resolves the latest publication when the server could not, then names it in the address in
 * place, so a reload never moves to a newer one (LW-2).
 */
function LatestPublication({ archive }: Readonly<{ archive: StoryArchive }>) {
  const latest = useQuery(latestPublicationOptions(archive));
  const publicationId = latest.data?.publicationId;
  useEffect(() => {
    if (publicationId) {
      const href = archiveHref(archive.storyId, { publicationId });
      window.history.replaceState(null, '', href);
    }
  }, [archive.storyId, publicationId]);

  if (latest.isError && isUnavailable(latest.error)) {
    return <NotAvailable storyId={archive.storyId} offersLatest={false} />;
  }
  if (latest.isError) {
    return (
      <ReadFailure
        title="The latest publication could not be read"
        onRetry={readOnClick(() => latest.refetch())}
        isRetrying={latest.isFetching}
      />
    );
  }
  return <Loading label="Finding the latest publication" />;
}

function usePublicationReads(
  archive: StoryArchive,
  publicationId: string,
  open: Opened | undefined,
) {
  const isOpen = open !== undefined;
  const opened = open ?? { documentId: '', versionId: '', start: 0 };
  return {
    publications: useInfiniteQuery(publicationsOptions(archive)),
    documents: useInfiniteQuery(documentsOptions(archive, publicationId)),
    document: useQuery({
      ...documentOptions(archive, publicationId, opened),
      enabled: isOpen,
    }),
    history: useInfiniteQuery({
      ...historyOptions(archive, publicationId, opened.documentId),
      enabled: isOpen,
    }),
  };
}

function PublicationArchive({
  archive,
  publicationId,
  open,
}: Readonly<{
  archive: StoryArchive;
  publicationId: string;
  open: Opened | undefined;
}>) {
  const reads = usePublicationReads(archive, publicationId, open);
  const { storyId } = archive;
  // Any read answering "not available" means the address names nothing to show (LW-14).
  if (Object.values(reads).some((read) => isUnavailable(read.error))) {
    return <NotAvailable storyId={storyId} offersLatest />;
  }
  return (
    <>
      <PublicationPicker
        storyId={storyId}
        publicationId={publicationId}
        publications={reads.publications}
      />
      <div className="grid gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <DocumentList
          storyId={storyId}
          publicationId={publicationId}
          open={open}
          documents={reads.documents}
        />
        {open ? (
          <div className="min-w-0 space-y-6">
            <OpenDocument
              storyId={storyId}
              publicationId={publicationId}
              open={open}
              document={reads.document}
              documents={reads.documents}
            />
            <VersionHistory
              storyId={storyId}
              open={open}
              history={reads.history}
            />
          </div>
        ) : null}
      </div>
    </>
  );
}
