import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import Link from 'next/link';
import { useId } from 'react';
import {
  Label,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type {
  Publication,
  PublicationPage,
} from '@offscreen/story-play/schemas';
import { archiveHref, showSelection } from '../address';
import { Loading, NextPage, ReadFailure, readOnClick } from './read-status';
import { TEXT_LINK } from './text-link';

type Publications = UseInfiniteQueryResult<InfiniteData<PublicationPage>>;

/** The publications region: which publication the archive shows, newest first. */
export function PublicationPicker({
  storyId,
  publicationId,
  publications,
}: Readonly<{
  storyId: string;
  publicationId: string;
  publications: Publications;
}>) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <PublicationSelect
          storyId={storyId}
          publicationId={publicationId}
          listed={publications.data?.pages.flatMap((page) => page.publications)}
        />
        <NextPage
          read={publications}
          label="Older publications"
          failure="Older publications could not be read"
        />
        <Link href={archiveHref(storyId)} className={TEXT_LINK}>
          Latest publication
        </Link>
      </div>
      {publications.isPending ? (
        <Loading label="Loading the publications" />
      ) : null}
      {publications.isError && !publications.isFetchNextPageError ? (
        <ReadFailure
          title="The publications could not be read"
          onRetry={readOnClick(() => publications.refetch())}
          isRetrying={publications.isFetching}
        />
      ) : null}
    </div>
  );
}

/** Choosing a publication adds a history entry for it. */
function PublicationSelect({
  storyId,
  publicationId,
  listed,
}: Readonly<{
  storyId: string;
  publicationId: string;
  listed: readonly Publication[] | undefined;
}>) {
  const id = useId();
  const items = [
    // A publication the loaded list does not hold stays selected as itself.
    ...(listed?.some((item) => item.id === publicationId)
      ? []
      : [{ value: publicationId, label: 'Selected publication' }]),
    ...(listed ?? []).map((item) => ({
      value: item.id,
      label: `Passage ${String(item.passageOrdinal)} (publication ${String(item.sequence)})`,
    })),
  ];
  return (
    <>
      <Label htmlFor={id}>Publication</Label>
      <Select
        items={items}
        value={publicationId}
        onValueChange={(next) => {
          if (next !== null) {
            showSelection(archiveHref(storyId, { publicationId: next }));
          }
        }}
      >
        <SelectTrigger id={id} className="max-w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {items.map((item) => (
            <SelectItem key={item.value} value={item.value}>
              {item.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </>
  );
}
