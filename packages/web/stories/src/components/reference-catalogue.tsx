'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import { type RefObject, useRef } from 'react';
import {
  Checkbox,
  Field,
  FieldLabel,
  Loading,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { referenceCatalogueOptions, type ReferenceScope } from '../queries';
import type { ChosenReference } from '../start.types';
import { NextPage } from './next-page';

interface ReferenceCatalogueProps {
  ownerTag: string;
  scope: ReferenceScope;
  /** What is attached, from either catalogue. */
  value: readonly ChosenReference[];
  onChange: (patch: { references: readonly ChosenReference[] }) => void;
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
        {[...items.values()].map(({ collectionId, title }) => (
          <ReferenceOption
            key={collectionId}
            reference={{ collectionId, title }}
            value={value}
            onChange={onChange}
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
  if (pages.isError) {
    return (
      <ReadFailure
        title="These collections could not be loaded."
        description="You can begin without them."
        onRetry={pages.refetch}
        retrying={pages.isFetching}
      />
    );
  }
  return (
    <Loading label="Loading the collections">
      <Skeleton className="h-11" />
    </Loading>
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
