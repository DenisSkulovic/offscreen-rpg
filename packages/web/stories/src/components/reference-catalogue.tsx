'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { type RefObject, useRef } from 'react';
import {
  Button,
  Checkbox,
  Field,
  FieldLabel,
  Loading,
  NextPage,
  FirstRead,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { referenceCatalogueOptions, type ReferenceScope } from '../queries';
import type { ChosenReference, ListedCollection } from '../start.types';

interface ReferenceCatalogueProps {
  ownerTag: string;
  scope: ReferenceScope;
  /** What is attached, from either catalogue. */
  value: readonly ChosenReference[];
  onChange: (patch: { references: readonly ChosenReference[] }) => void;
  onLookInside: (collection: ListedCollection, entry: HTMLElement) => void;
}

/** The participant's own collections, or those shared with them; each is attached at once (STW-44). */
export function ReferenceCatalogue({
  scope,
  ...props
}: ReferenceCatalogueProps) {
  const listRef = useRef<HTMLFieldSetElement>(null);
  return (
    <fieldset ref={listRef} tabIndex={-1} className="space-y-1">
      <legend className="font-medium">
        {scope === 'mine' ? 'Your collections' : 'Shared with you'}
      </legend>
      <CatalogueBody scope={scope} listRef={listRef} {...props} />
    </fieldset>
  );
}

function CatalogueBody({
  ownerTag,
  scope,
  value,
  onChange,
  onLookInside,
  listRef,
}: ReferenceCatalogueProps & {
  listRef: RefObject<HTMLFieldSetElement | null>;
}) {
  const pages = useInfiniteQuery(referenceCatalogueOptions(ownerTag, scope));
  if (pages.data) {
    // The list is live: a collection may appear on two pages.
    const items = new Map(
      pages.data.pages
        .flatMap((page) => page.items)
        .map((item) => [item.collectionId, item]),
    );
    return (
      <>
        {pages.isRefetchError && (
          <ReadFailure
            title="These collections could not be refreshed."
            description="What you see may be out of date."
            onRetry={pages.refetch}
            retrying={pages.isFetching}
          />
        )}
        {items.size === 0 && !pages.hasNextPage && <p>There are none.</p>}
        {[...items.values()].map((listed) => (
          <ReferenceRow
            key={listed.collectionId}
            listed={listed}
            value={value}
            onChange={onChange}
            onLookInside={onLookInside}
          />
        ))}
        <NextPage
          read={pages}
          label="More collections"
          failure="More collections could not be loaded. The list above is not complete."
          listRef={listRef}
        />
      </>
    );
  }
  return (
    <FirstRead
      failed={pages.isError}
      title="These collections could not be loaded."
      description="You can begin without them."
      onRetry={pages.refetch}
      retrying={pages.isFetching}
    >
      <Loading label="Loading the collections">
        <Skeleton className="h-11" />
      </Loading>
    </FirstRead>
  );
}

/** One entry of a catalogue: whether it is attached, and the way into it. */
function ReferenceRow({
  listed,
  onLookInside,
  ...props
}: Pick<ReferenceCatalogueProps, 'value' | 'onChange' | 'onLookInside'> & {
  listed: ListedCollection;
}) {
  const { collectionId, title } = listed;
  return (
    <div className="flex items-center gap-2">
      <ReferenceOption reference={{ collectionId, title }} {...props} />
      <Button
        variant="ghost"
        className="shrink-0"
        aria-label={`Look inside ${title}`}
        onClick={(event) => {
          onLookInside(
            { collectionId, edition: listed.edition, title },
            event.currentTarget,
          );
        }}
      >
        Look inside
      </Button>
    </div>
  );
}

/** One collection, attached or not; none beyond the Stories bound, which the server refuses. */
function ReferenceOption({
  reference,
  value,
  onChange,
}: Pick<ReferenceCatalogueProps, 'value' | 'onChange'> & {
  reference: ChosenReference;
}) {
  const others = value.filter((r) => r.collectionId !== reference.collectionId);
  const isAttached = others.length < value.length;
  return (
    <Field
      orientation="horizontal"
      className="min-w-0 flex-1"
      disabled={!isAttached && value.length >= STORY_LIMITS.maxReferences}
    >
      <Checkbox
        checked={isAttached}
        onCheckedChange={(next) => {
          onChange({ references: next ? [...value, reference] : others });
        }}
      />
      <FieldLabel className="min-h-11 min-w-0 wrap-break-word">
        <span dir="auto">{reference.title}</span>
      </FieldLabel>
    </Field>
  );
}
