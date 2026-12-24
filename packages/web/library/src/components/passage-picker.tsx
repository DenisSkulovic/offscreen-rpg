import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import Link from 'next/link';
import {
  Field,
  FieldLabel,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@offscreen/design-system';
import type { PassagePage } from '@offscreen/story-play/schemas';
import { archiveHref, showSelection } from '../address';
import { readOnClick } from '../read-on-click';
import { Loading, NextPage, ReadFailure } from './read-status';
import { TEXT_LINK } from './text-link.styles';

type Passages = UseInfiniteQueryResult<InfiniteData<PassagePage>>;
type Passage = PassagePage['items'][number];

/** The passages region: which passage the archive shows, newest first. */
export function PassagePicker({
  storyId,
  passage,
  passages,
}: Readonly<{
  storyId: string;
  passage: number;
  passages: Passages;
}>) {
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <PassageSelect
          storyId={storyId}
          passage={passage}
          listed={passages.data?.pages.flatMap((page) => page.items)}
        />
        <NextPage
          read={passages}
          label="Older passages"
          failure="Older passages could not be read"
        />
        <Link href={archiveHref(storyId)} className={TEXT_LINK}>
          Latest passage
        </Link>
      </div>
      {passages.isPending ? <Loading label="Loading the passages" /> : null}
      {passages.isError && !passages.isFetchNextPageError ? (
        <ReadFailure
          title="The passages could not be read"
          onRetry={readOnClick(() => passages.refetch())}
          isRetrying={passages.isFetching}
        />
      ) : null}
    </div>
  );
}

/** Choosing a passage adds a history entry for it. */
function PassageSelect({
  storyId,
  passage,
  listed,
}: Readonly<{
  storyId: string;
  passage: number;
  listed: readonly Passage[] | undefined;
}>) {
  const items = [
    // A passage the loaded list does not hold stays selected as itself.
    ...(listed?.some((item) => item.number === passage)
      ? []
      : [{ value: String(passage), label: `Passage ${String(passage)}` }]),
    ...(listed ?? []).map((item) => ({
      value: String(item.number),
      label: `Passage ${String(item.number)}`,
    })),
  ];
  return (
    <Field orientation="horizontal" className="w-auto max-w-full">
      <FieldLabel>Passage</FieldLabel>
      <Select
        items={items}
        value={String(passage)}
        onValueChange={(next) => {
          if (next !== null) {
            showSelection(archiveHref(storyId, { passage: Number(next) }));
          }
        }}
      >
        <SelectTrigger className="max-w-full">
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
    </Field>
  );
}
