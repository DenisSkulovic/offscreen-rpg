'use client';

import type { UseQueryResult } from '@tanstack/react-query';
import { type ReactNode, useId, useState } from 'react';
import {
  Badge,
  Button,
  DialogClose,
  DialogFooter,
  FirstRead,
  Loading,
  Skeleton,
} from '@offscreen/design-system';

export interface PickerItem {
  id: string;
  name: string;
  /** A word beside the name in the list. */
  mark?: string | undefined;
  /** What the participant reads about it before choosing. */
  detail: ReactNode;
  /** What Select would do beyond choosing, shown beside it. */
  note?: string | undefined;
  selectable: boolean;
}

interface PickerChoicesProps {
  label: string;
  /** The read its catalogue comes from. */
  read: Pick<UseQueryResult, 'data' | 'isError' | 'isFetching'> & {
    refetch: () => Promise<unknown>;
  };
  wording: { loading: string; failed: string; stale: string; empty: string };
  items: readonly PickerItem[];
  /** The item viewed on opening; without a match, the first. */
  initialId: string | undefined;
  onSelect: (id: string) => void;
}

/** A list beside the details of the item being viewed; only Select changes anything. */
export function PickerChoices({
  label,
  read,
  wording,
  items,
  initialId,
  onSelect,
}: PickerChoicesProps) {
  const [viewedId, setViewedId] = useState(initialId);
  const viewed = items.find((item) => item.id === viewedId) ?? items[0];
  const failure = {
    title: read.data === undefined ? wording.failed : wording.stale,
    onRetry: read.refetch,
    retrying: read.isFetching,
  };
  if (viewed) {
    return (
      <>
        <div className="flex min-h-0 flex-col gap-4">
          {(read.data === undefined || read.isError) && (
            <FirstRead failed={read.isError} {...failure}>
              {null}
            </FirstRead>
          )}
          <div className="grid min-h-0 grid-rows-[minmax(6rem,auto)_minmax(8rem,1fr)] gap-4 overflow-y-auto sm:h-[50dvh] sm:grid-cols-[14rem_minmax(0,1fr)] sm:grid-rows-1">
            <ItemList
              label={label}
              items={items}
              viewedId={viewed.id}
              onView={setViewedId}
            />
            <ItemDetails item={viewed} />
          </div>
        </div>
        <SelectFooter item={viewed} onSelect={onSelect} />
      </>
    );
  }
  if (read.data === undefined || read.isError) {
    return (
      <FirstRead failed={read.isError} {...failure}>
        <Loading label={wording.loading}>
          <Skeleton className="h-40" />
        </Loading>
      </FirstRead>
    );
  }
  return <p>{wording.empty}</p>;
}

function ItemList({
  label,
  items,
  viewedId,
  onView,
}: {
  label: string;
  items: readonly PickerItem[];
  viewedId: string;
  onView: (id: string) => void;
}) {
  return (
    <ul
      aria-label={label}
      className="max-h-40 space-y-1 overflow-y-auto sm:max-h-none sm:border-e sm:border-border sm:pe-3"
    >
      {items.map((item) => (
        <li key={item.id}>
          <Button
            variant={item.id === viewedId ? 'secondary' : 'ghost'}
            size="choice"
            aria-pressed={item.id === viewedId}
            className="w-full flex-wrap"
            onClick={() => {
              onView(item.id);
            }}
          >
            <span dir="auto">{item.name}</span>
            {item.mark && <Badge variant="outline">{item.mark}</Badge>}
          </Button>
        </li>
      ))}
    </ul>
  );
}

function ItemDetails({ item }: { item: PickerItem }) {
  return (
    <section
      aria-label={item.name}
      // eslint-disable-next-line jsx-a11y-x/no-noninteractive-tabindex -- a long description must scroll from the keyboard, and Safari focuses no scroll area by itself
      tabIndex={0}
      className="space-y-3 overflow-y-auto wrap-break-word"
    >
      <h3 dir="auto" className="text-lg font-semibold">
        {item.name}
      </h3>
      {item.detail}
    </section>
  );
}

function SelectFooter({
  item,
  onSelect,
}: {
  item: PickerItem;
  onSelect: (id: string) => void;
}) {
  const noteId = useId();
  return (
    <DialogFooter className="sm:items-center">
      {item.note && (
        <p id={noteId} className="sm:me-auto">
          {item.note}
        </p>
      )}
      <DialogClose
        render={<Button />}
        aria-describedby={item.note && noteId}
        disabled={!item.selectable}
        onClick={() => {
          onSelect(item.id);
        }}
      >
        Select
      </DialogClose>
    </DialogFooter>
  );
}
