'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { useEffect, useState } from 'react';
import { Button, Skeleton } from '@offscreen/design-system';
import { DocumentViewer } from '@offscreen/document-viewer';
import { DocumentTree } from '../components/document-tree';
import { PublicationSelect } from '../components/publication-select';
import { VersionHistory } from '../components/version-history';
import {
  documentListOptions,
  documentOptions,
  historyOptions,
  isUnavailable,
  latestPublicationOptions,
  publicationChoicesOptions,
} from '../queries';

/** The URL state: exact identities only. */
export type ArchiveSelection = {
  publication?: string | undefined;
  document?: string | undefined;
  version?: string | undefined;
};

export type ArchiveScreenProps = {
  storyId: string;
  ownerTag: string;
  initial?: ArchiveSelection;
};

function Failure({ onRetry }: Readonly<{ onRetry: () => void }>) {
  return (
    <div role="alert" className="space-y-2">
      <p>The archive could not be read right now.</p>
      <Button type="button" onClick={onRetry}>
        Try again
      </Button>
    </div>
  );
}

export function ArchiveScreen({
  storyId,
  ownerTag,
  initial = {},
}: ArchiveScreenProps) {
  const [selection, setSelection] = useState<ArchiveSelection>(initial);
  const [start, setStart] = useState(0);

  const latest = useQuery({
    ...latestPublicationOptions(ownerTag, storyId),
    enabled: !selection.publication,
  });
  const publicationId = selection.publication ?? latest.data?.publicationId;
  const { document: documentId, version: versionId } = selection;

  const choices = useInfiniteQuery(
    publicationChoicesOptions(ownerTag, storyId),
  );
  const documents = useInfiniteQuery({
    ...documentListOptions(ownerTag, storyId, publicationId ?? ''),
    enabled: !!publicationId,
  });
  const edition = documents.data?.pages[0]?.edition;
  const body = useQuery({
    ...documentOptions(ownerTag, storyId, {
      publicationId: publicationId ?? '',
      edition: edition ?? 0,
      documentId: documentId ?? '',
      versionId: versionId ?? '',
      start,
    }),
    enabled: !!(publicationId && edition && documentId && versionId),
  });
  const history = useInfiniteQuery({
    ...historyOptions(ownerTag, storyId, publicationId ?? '', documentId ?? ''),
    enabled: !!(publicationId && documentId),
  });

  // The address names the concrete publication, so a reload never moves to a newer one.
  useEffect(() => {
    if (!publicationId) {
      return;
    }
    const url = new URL(window.location.href);
    const next = {
      publication: publicationId,
      document: documentId,
      version: versionId,
    };
    for (const [key, value] of Object.entries(next)) {
      if (value) {
        url.searchParams.set(key, value);
      } else {
        url.searchParams.delete(key);
      }
    }
    window.history.replaceState(window.history.state, '', url);
  }, [publicationId, documentId, versionId]);

  const select = (next: ArchiveSelection) => {
    setStart(0);
    setSelection(next);
  };
  const showLatest = () => {
    select({});
    // A publication already resolved in this visit is read again.
    if (!selection.publication) {
      void latest.refetch();
    }
  };

  const unavailable = [latest, documents, body, history].some((query) =>
    isUnavailable(query.error),
  );
  const items = documents.data?.pages.flatMap((page) => page.items) ?? [];
  const listFailed = latest.isError || documents.isError;

  return (
    <main className="mx-auto w-full max-w-4xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Archive</h1>
      <nav aria-label="Story">
        <Link href={`/stories/${storyId}`} className="underline">
          Back to story
        </Link>
      </nav>
      {unavailable ? (
        <div className="space-y-2">
          <p role="status">This is not available.</p>
          {selection.publication && (
            <Button type="button" variant="outline" onClick={showLatest}>
              Go to the latest publication
            </Button>
          )}
        </div>
      ) : (
        <>
          {publicationId && (
            <div className="flex flex-wrap items-center gap-3">
              <PublicationSelect
                publications={
                  choices.data?.pages.flatMap((page) => page.publications) ?? []
                }
                value={publicationId}
                onChange={(publication) => select({ publication })}
              />
              {choices.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void choices.fetchNextPage()}
                >
                  Older publications
                </Button>
              )}
              <Button type="button" variant="outline" onClick={showLatest}>
                Latest publication
              </Button>
              {edition && <span>Exact edition {edition}</span>}
            </div>
          )}
          {listFailed ? (
            <Failure
              onRetry={() =>
                void (publicationId ? documents.refetch() : latest.refetch())
              }
            />
          ) : !documents.data ? (
            <div role="status" aria-label="Loading the archive">
              <span className="sr-only">Loading the archive</span>
              <Skeleton className="h-40 w-full" />
            </div>
          ) : (
            <div className="grid gap-4 md:grid-cols-[16rem_1fr]">
              <div className="space-y-2">
                {items.length === 0 && <p>There are no documents here.</p>}
                <DocumentTree
                  items={items}
                  selected={documentId}
                  onSelect={(item) =>
                    select({
                      publication: publicationId,
                      document: item.documentId,
                      version: item.versionId,
                    })
                  }
                />
                {documents.hasNextPage && (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => void documents.fetchNextPage()}
                  >
                    More documents
                  </Button>
                )}
              </div>
              {documentId && versionId && (
                <div className="min-w-0 space-y-4">
                  {body.isError ? (
                    <Failure onRetry={() => void body.refetch()} />
                  ) : (
                    <>
                      {body.data && (
                        <h2 className="font-semibold break-all">
                          {body.data.path}
                        </h2>
                      )}
                      <DocumentViewer
                        label="Document"
                        headingLevel={2}
                        body={body.data?.text ?? ''}
                        mode={
                          body.data?.path.endsWith('.md') ? 'markdown' : 'text'
                        }
                        state={body.data ? 'ready' : 'loading'}
                        {...(body.data &&
                          (start > 0 || body.data.nextStart !== undefined) && {
                            range: {
                              start: body.data.start,
                              end: body.data.end,
                              ...(body.data.nextStart !== undefined && {
                                nextStart: body.data.nextStart,
                              }),
                            },
                          })}
                      />
                      <div className="flex gap-3">
                        {start > 0 && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setStart(0)}
                          >
                            From the beginning
                          </Button>
                        )}
                        {body.data?.nextStart !== undefined && (
                          <Button
                            type="button"
                            variant="outline"
                            onClick={() => setStart(body.data?.nextStart ?? 0)}
                          >
                            Next part
                          </Button>
                        )}
                      </div>
                    </>
                  )}
                  {history.isError ? (
                    <Failure onRetry={() => void history.refetch()} />
                  ) : (
                    <VersionHistory
                      versions={
                        history.data?.pages.flatMap((page) => page.versions) ??
                        []
                      }
                      selected={versionId}
                      onSelect={(version) =>
                        select({
                          publication: version.publicationId,
                          document: documentId,
                          version: version.versionId,
                        })
                      }
                      onMore={
                        history.hasNextPage
                          ? () => void history.fetchNextPage()
                          : undefined
                      }
                    />
                  )}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </main>
  );
}
