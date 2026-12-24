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
  type OpenedVersion,
  readArchiveAddress,
  storyHref,
} from '../address';
import { DocumentList } from '../components/document-list';
import { NotAvailable } from '../components/not-available';
import { OpenDocument } from '../components/open-document';
import { PassagePicker } from '../components/passage-picker';
import { Loading, ReadFailure } from '../components/read-status';
import { TEXT_LINK } from '../components/text-link.styles';
import { VersionHistory } from '../components/version-history';
import {
  browserArchive,
  documentOptions,
  documentsOptions,
  historyOptions,
  latestPassageOptions,
  passagesOptions,
  type StoryArchive,
} from '../queries';
import { readOnClick } from '../read-on-click';
import { isUnavailable } from '../refusals';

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
      return <LatestPassage archive={archive} />;
    case 'passage':
      return (
        <PassageArchive
          archive={archive}
          passage={address.passage}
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
 * Resolves the latest passage when the server could not, then names it in the address in
 * place, so a reload never moves to a newer one (LW-2).
 */
function LatestPassage({ archive }: Readonly<{ archive: StoryArchive }>) {
  const latest = useQuery(latestPassageOptions(archive));
  const passage = latest.data?.items[0]?.number;
  useEffect(() => {
    if (passage !== undefined) {
      const href = archiveHref(archive.storyId, { passage });
      window.history.replaceState(null, '', href);
    }
  }, [archive.storyId, passage]);

  if (
    (latest.isError && isUnavailable(latest.error)) ||
    (latest.isSuccess && passage === undefined)
  ) {
    return <NotAvailable storyId={archive.storyId} offersLatest={false} />;
  }
  if (latest.isError) {
    return (
      <ReadFailure
        title="The latest passage could not be read"
        onRetry={readOnClick(() => latest.refetch())}
        isRetrying={latest.isFetching}
      />
    );
  }
  return <Loading label="Finding the latest passage" />;
}

function usePassageReads(
  archive: StoryArchive,
  passage: number,
  open: OpenedVersion | undefined,
) {
  const isOpen = open !== undefined;
  const opened = open ?? { documentId: '', versionId: '' };
  return {
    passages: useInfiniteQuery(passagesOptions(archive)),
    documents: useInfiniteQuery(documentsOptions(archive, passage)),
    document: useQuery({
      ...documentOptions(archive, passage, opened),
      enabled: isOpen,
    }),
    history: useQuery({
      ...historyOptions(archive, passage, opened.documentId),
      enabled: isOpen,
    }),
  };
}

function PassageArchive({
  archive,
  passage,
  open,
}: Readonly<{
  archive: StoryArchive;
  passage: number;
  open: OpenedVersion | undefined;
}>) {
  const reads = usePassageReads(archive, passage, open);
  const { storyId } = archive;
  // Any read answering "not available" means the address names nothing to show (LW-14).
  if (Object.values(reads).some((read) => isUnavailable(read.error))) {
    return <NotAvailable storyId={storyId} offersLatest />;
  }
  return (
    <>
      <PassagePicker
        storyId={storyId}
        passage={passage}
        passages={reads.passages}
      />
      <div className="grid gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <DocumentList
          storyId={storyId}
          passage={passage}
          open={open}
          documents={reads.documents}
        />
        {open ? (
          <div className="min-w-0 space-y-6">
            <OpenDocument document={reads.document} />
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
