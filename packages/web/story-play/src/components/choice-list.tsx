'use client';

import { Button } from '@offscreen/design-system';
import type { Publication } from '@offscreen/story-play/schemas';
import type { Command } from '../use-command';
import { PaidButton } from './paid-button';

export interface ChoiceListProps {
  publication: Publication;
  /** Present only when the server offers a choice at this passage. */
  expectedPublicationId?: string | undefined;
  command: Command;
  storyId: string;
  ownerTag: string;
}

export function ChoiceList({
  publication,
  expectedPublicationId,
  command,
  storyId,
  ownerTag,
}: ChoiceListProps) {
  const open = expectedPublicationId === publication.id;
  return (
    <ul aria-label="What you can do" className="space-y-3">
      {publication.offeredIntentions.map((intention) => (
        <li key={`${publication.id}:${String(intention.ordinal)}`}>
          {open ? (
            <PaidButton
              label={intention.label}
              request={{
                purpose: 'decision',
                tuple: {
                  expectedPublicationId: publication.id,
                  optionOrdinal: intention.ordinal,
                },
              }}
              command={command}
              storyId={storyId}
              ownerTag={ownerTag}
            />
          ) : (
            <Button
              variant="outline"
              className="h-auto min-h-8 py-1 text-left whitespace-normal"
              disabled
            >
              {intention.label}
            </Button>
          )}
        </li>
      ))}
    </ul>
  );
}
