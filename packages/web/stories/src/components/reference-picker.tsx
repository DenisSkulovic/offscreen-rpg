'use client';

import { useRef } from 'react';
import { Button, DialogClose, DialogFooter } from '@offscreen/design-system';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { useWayBack } from '../hooks/use-way-back';
import type { ChosenReference, ListedCollection } from '../start.types';
import { CollectionContents } from './collection-contents';
import { PickerWindow } from './picker-window';
import { ReferenceCatalogue } from './reference-catalogue';

interface ReferencePickerProps {
  ownerTag: string;
  value: readonly ChosenReference[];
  onChange: (patch: { references: readonly ChosenReference[] }) => void;
}

/** The attached collections, and the window that attaches and detaches them (STW-44). */
export function ReferencePicker(props: ReferencePickerProps) {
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
              <span dir="auto" className="min-w-0 wrap-break-word">
                {title}
              </span>
              <Button
                variant="ghost"
                aria-label={`Remove ${title}`}
                onClick={() => {
                  onChange({
                    references: value.filter(
                      (r) => r.collectionId !== collectionId,
                    ),
                  });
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
        <CollectionChoices {...props} />
        <DialogFooter>
          <DialogClose render={<Button />}>Done</DialogClose>
        </DialogFooter>
      </PickerWindow>
    </div>
  );
}

/** Both catalogues, or in their place the collection that is looked into (STW-130). */
function CollectionChoices(props: ReferencePickerProps) {
  const { opened, listRef, open, back } = useWayBack<ListedCollection>();
  return (
    <div className="flex min-h-0 flex-col">
      <div
        ref={listRef}
        tabIndex={-1}
        hidden={opened !== undefined}
        className="space-y-4 overflow-y-auto"
      >
        <p className="text-muted-foreground">
          The Storyteller can draw on attached collections. Attach up to{' '}
          {STORY_LIMITS.maxReferences}.
        </p>
        <ReferenceCatalogue {...props} scope="mine" onLookInside={open} />
        <ReferenceCatalogue {...props} scope="shared" onLookInside={open} />
      </div>
      {opened && (
        <CollectionContents
          ownerTag={props.ownerTag}
          collection={opened}
          onBack={back}
        />
      )}
    </div>
  );
}
