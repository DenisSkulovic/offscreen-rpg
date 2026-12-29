'use client';

import type {
  InfiniteData,
  UseInfiniteQueryResult,
} from '@tanstack/react-query';
import Link from 'next/link';
import { type RefObject, useRef } from 'react';
import {
  Field,
  FieldLabel,
  FirstRead,
  Loading,
  NextPage,
  ReadFailure,
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import type { PassagePage } from '@offscreen/story-play/schemas';
import { archiveHref, showSelection } from '../address';
import { passageName } from '../passage-name';

interface PassagePickerProps {
  storyId: string;
  passage: number;
  passages: UseInfiniteQueryResult<InfiniteData<PassagePage>>;
  /** The story has a setup, which is offered below the passages (LW-41). */
  hasSetup?: boolean;
}

/** The passages region: which passage the archive shows, newest first. */
export function PassagePicker({
  storyId,
  passage,
  passages,
  hasSetup = false,
}: PassagePickerProps) {
  const choiceRef = useRef<HTMLButtonElement>(null);
  const listed = [
    ...(passages.data?.pages.flatMap((page) =>
      page.items.map((item) => item.number),
    ) ?? []),
    ...(hasSetup ? [0] : []),
  ];
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <PassageSelect
          ref={choiceRef}
          passage={passage}
          // A passage the loaded list does not hold stays selected as itself.
          choices={listed.includes(passage) ? listed : [passage, ...listed]}
          onSelect={(next) => {
            showSelection(archiveHref(storyId, { passage: next }));
          }}
        />
        <NextPage
          read={passages}
          label="Older passages"
          failure="Older passages could not be loaded."
          listRef={choiceRef}
        />
        <TextLink render={<Link href={archiveHref(storyId)} />}>
          Latest passage
        </TextLink>
      </div>
      {!passages.data && (
        <FirstRead
          failed={passages.isError}
          title="The passages could not be loaded."
          onRetry={passages.refetch}
          retrying={passages.isFetching}
        >
          <Loading label="Loading the passages">
            <Skeleton className="h-4 w-40" />
          </Loading>
        </FirstRead>
      )}
      {passages.isRefetchError && (
        <ReadFailure
          title="The passages could not be refreshed."
          description="The newest ones may be missing."
          onRetry={passages.refetch}
          retrying={passages.isFetching}
        />
      )}
    </div>
  );
}

function PassageSelect({
  ref,
  passage,
  choices,
  onSelect,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  passage: number;
  choices: readonly number[];
  onSelect: (passage: number) => void;
}) {
  const items = choices.map((choice) => ({
    value: choice,
    label: passageName(choice),
  }));
  return (
    <Field orientation="horizontal" className="w-auto max-w-full">
      <FieldLabel>Passage</FieldLabel>
      <Select
        items={items}
        value={passage}
        onValueChange={(next) => {
          if (next !== null) {
            onSelect(next);
          }
        }}
      >
        <SelectTrigger ref={ref} className="max-w-full">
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
