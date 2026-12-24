import { useInfiniteQuery } from '@tanstack/react-query';
import { useRef } from 'react';
import {
  Button,
  Checkbox,
  DialogClose,
  DialogFooter,
  Label,
} from '@offscreen/design-system';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { referenceCatalogueOptions, type ReferenceScope } from '../queries';
import { PickerWindow } from './picker-dialog';

/** The Stories limit; the server refuses more. */
const MAX_REFERENCES = STORY_LIMITS.maxReferences;

export interface ChosenReference {
  collectionId: string;
  edition: number;
  title: string;
}

type Props = Readonly<{
  ownerTag: string;
  value: readonly ChosenReference[];
  onChange: (value: ChosenReference[]) => void;
}>;

/** One collection, chosen or not; a fifth cannot be chosen. */
function ReferenceOption({
  id,
  reference,
  value,
  onChange,
}: Readonly<{
  id: string;
  reference: ChosenReference;
  value: Props['value'];
  onChange: Props['onChange'];
}>) {
  const { collectionId, edition, title } = reference;
  const chosen = value.some((r) => r.collectionId === collectionId);
  return (
    <div className="flex items-center gap-2">
      <Checkbox
        id={id}
        checked={chosen}
        disabled={!chosen && value.length >= MAX_REFERENCES}
        onCheckedChange={() => {
          onChange(
            chosen
              ? value.filter((r) => r.collectionId !== collectionId)
              : [...value, { collectionId, edition, title }],
          );
        }}
      />
      <Label
        htmlFor={id}
        className="min-h-11 flex-1 font-normal wrap-break-word"
      >
        {title}
      </Label>
    </div>
  );
}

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
          Collections could not be read. You can begin without them.
        </p>
      ) : null}
      {pages.isPending ? <p>Loading collections</p> : null}
      {pages.isSuccess && items.length === 0 ? (
        <p className="text-sm">None.</p>
      ) : null}
      {items.map((item) => (
        <ReferenceOption
          key={item.collectionId}
          id={`reference-${scope}-${item.collectionId}`}
          reference={item}
          value={value}
          onChange={onChange}
        />
      ))}
      {pages.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          onClick={() => {
            pages.fetchNextPage().catch(() => undefined);
          }}
        >
          More collections
        </Button>
      )}
    </fieldset>
  );
}

/** The attached collections, and the window that attaches and detaches them (STW-44). */
export function ReferencePicker(props: Props) {
  const { value, onChange } = props;
  const triggerRef = useRef<HTMLButtonElement>(null);
  return (
    <div className="space-y-2">
      {value.length > 0 && (
        <ul aria-label="Attached collections" className="space-y-1">
          {value.map(({ collectionId, title }) => (
            <li
              key={collectionId}
              className="flex items-center justify-between gap-2"
            >
              <span className="min-w-0 wrap-break-word">{title}</span>
              <Button
                type="button"
                variant="ghost"
                aria-label={`Remove ${title}`}
                onClick={() => {
                  onChange(
                    value.filter((r) => r.collectionId !== collectionId),
                  );
                  triggerRef.current?.focus();
                }}
              >
                Remove
              </Button>
            </li>
          ))}
        </ul>
      )}
      <PickerWindow
        trigger="Add collections"
        triggerRef={triggerRef}
        title="Library collections"
      >
        <div className="space-y-4 overflow-y-auto">
          <p className="text-muted-foreground">
            The Storyteller can draw on attached collections. Attach up to{' '}
            {MAX_REFERENCES}.
          </p>
          <Catalogue {...props} scope="mine" />
          <Catalogue {...props} scope="shared" />
        </div>
        <DialogFooter>
          <DialogClose render={<Button type="button" />}>Done</DialogClose>
        </DialogFooter>
      </PickerWindow>
    </div>
  );
}
