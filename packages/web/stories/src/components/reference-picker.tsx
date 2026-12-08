import { useInfiniteQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { Button } from '@offscreen/design-system';
import { referenceCatalogueOptions, type ReferenceScope } from '../queries';

/** The story owner's limit; the server refuses more. */
const MAX_REFERENCES = 4;

export type ChosenReference = {
  collectionId: string;
  edition: number;
  title: string;
};

type Props = Readonly<{
  ownerTag: string;
  value: readonly ChosenReference[];
  onChange: (value: ChosenReference[]) => void;
}>;

function Catalogue({
  scope,
  ownerTag,
  value,
  onChange,
}: Props & { scope: ReferenceScope }) {
  const pages = useInfiniteQuery(referenceCatalogueOptions(ownerTag, scope));
  // The list is live: a collection may appear on two pages.
  const items = [
    ...new Map(
      pages.data?.pages
        .flatMap((page) => page.items)
        .map((item) => [item.collectionId, item]),
    ).values(),
  ];
  return (
    <fieldset className="space-y-1">
      <legend className="font-medium">
        {scope === 'mine' ? 'Your collections' : 'Shared with you'}
      </legend>
      {pages.isError ? (
        <p role="alert">
          References are unavailable. You can begin without them.
        </p>
      ) : pages.isPending ? (
        <p>Loading collections</p>
      ) : items.length === 0 ? (
        <p className="text-sm">None.</p>
      ) : null}
      {items.map(({ collectionId, edition, title }) => {
        const chosen = value.some((r) => r.collectionId === collectionId);
        return (
          <label key={collectionId} className="flex gap-2">
            <input
              type="checkbox"
              checked={chosen}
              disabled={!chosen && value.length >= MAX_REFERENCES}
              onChange={() =>
                onChange(
                  chosen
                    ? value.filter((r) => r.collectionId !== collectionId)
                    : [...value, { collectionId, edition, title }],
                )
              }
            />
            <span className="break-words">{title}</span>
          </label>
        );
      })}
      {pages.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          onClick={() => void pages.fetchNextPage()}
        >
          More collections
        </Button>
      )}
    </fieldset>
  );
}

export function ReferencePicker(props: Props) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-2">
      <Button
        type="button"
        variant="outline"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        Add references
      </Button>
      {props.value.length > 0 && (
        <p className="text-sm">
          References: {props.value.map((r) => r.title).join(', ')}
        </p>
      )}
      {open && (
        <>
          <Catalogue {...props} scope="mine" />
          <Catalogue {...props} scope="shared" />
        </>
      )}
    </div>
  );
}
