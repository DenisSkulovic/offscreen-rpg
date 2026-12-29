'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import type { ComponentProps, Ref } from 'react';
import { Page, PageHeader, TextLink } from '@offscreen/design-system';
import {
  archiveHref,
  type ArchiveSelection,
  readArchiveAddress,
  storyHref,
} from '../address';
import { DocumentList } from '../components/document-list';
import { LatestPassage } from '../components/latest-passage';
import { NotAvailable } from '../components/not-available';
import { OpenDocument } from '../components/open-document';
import { PassagePicker } from '../components/passage-picker';
import { SelectionLink } from '../components/selection-link';
import { VersionHistory } from '../components/version-history';
import { useDocumentFocus } from '../hooks/use-document-focus';
import {
  browserArchive,
  documentOptions,
  documentsOptions,
  historyOptions,
  passagesOptions,
  setupOptions,
  type StoryArchive,
} from '../queries';
import { isUnavailable } from '../refusals';

interface ArchiveScreenProps {
  storyId: string;
  ownerTag: string;
}

/** The selection lives in the address; every region reads what it shows from it. */
export function ArchiveScreen({ storyId, ownerTag }: ArchiveScreenProps) {
  return (
    <Page width="wide">
      <PageHeader title="Archive" />
      <nav aria-label="Story">
        <TextLink render={<Link href={storyHref(storyId)} />}>
          Back to the story
        </TextLink>
      </nav>
      <ArchiveContent archive={browserArchive(storyId, ownerTag)} />
    </Page>
  );
}

function ArchiveContent({ archive }: { archive: StoryArchive }) {
  const address = readArchiveAddress(useSearchParams());
  switch (address.kind) {
    case 'invalid':
      return <NotAvailable latestHref={archiveHref(archive.storyId)} />;
    case 'latest':
      return <LatestPassage archive={archive} />;
    case 'passage':
      return <PassageArchive archive={archive} selection={address} />;
  }
}

function PassageArchive({
  archive,
  selection: { passage, open },
}: {
  archive: StoryArchive;
  selection: ArchiveSelection;
}) {
  const passages = useInfiniteQuery(passagesOptions(archive));
  const documents = useInfiniteQuery(documentsOptions(archive, passage));
  const document = useQuery(documentOptions(archive, passage, open));
  const history = useQuery(historyOptions(archive, passage, open?.documentId));
  // At passage 0 the address says that there is one; without an answer it is not offered.
  const setup = useQuery({ ...setupOptions(archive), enabled: passage !== 0 });
  const { storyId } = archive;
  const headingRef = useDocumentFocus(passage, open?.documentId);

  // Refused first, before what was read: the address names nothing to show, or no longer does (LW-14).
  // A further page that fails says so in its list (LW-29).
  const failures = [
    passages.isFetchNextPageError ? null : passages.error,
    documents.isFetchNextPageError ? null : documents.error,
    document.error,
    history.error,
  ];
  if (failures.some(isUnavailable)) {
    return <NotAvailable latestHref={archiveHref(storyId)} />;
  }
  return (
    <>
      <PassagePicker
        storyId={storyId}
        passage={passage}
        passages={passages}
        hasSetup={passage === 0 || setup.data === true}
      />
      <div className="grid gap-6 md:grid-cols-[minmax(0,16rem)_minmax(0,1fr)]">
        <DocumentList
          storyId={storyId}
          passage={passage}
          open={open}
          documents={documents}
        />
        {open && (
          <OpenColumn
            storyId={storyId}
            passage={passage}
            open={open}
            document={document}
            headingRef={headingRef}
            history={history}
          />
        )}
      </div>
    </>
  );
}

/** The open document and its history, with the way back to the list in a narrow window. */
function OpenColumn({
  storyId,
  passage,
  open,
  document,
  headingRef,
  history,
}: Pick<
  ComponentProps<typeof VersionHistory>,
  'storyId' | 'passage' | 'open' | 'history'
> & {
  document: ComponentProps<typeof OpenDocument>['document'];
  headingRef: Ref<HTMLHeadingElement>;
}) {
  return (
    <div className="min-w-0 space-y-6">
      <p className="md:hidden">
        <SelectionLink href={archiveHref(storyId, { passage })} current={false}>
          Back to the documents
        </SelectionLink>
      </p>
      <OpenDocument
        key={`${String(passage)}:${open.versionId}`}
        document={document}
        headingRef={headingRef}
      />
      <VersionHistory
        storyId={storyId}
        passage={passage}
        open={open}
        history={history}
      />
    </div>
  );
}
