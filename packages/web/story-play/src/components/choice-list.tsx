'use client';

import { Button } from '@offscreen/design-system';
import type { Command } from '../use-command';
import type { StoryView } from '@offscreen/story-play/renewal/schemas';
import { PaidButton } from './paid-button';

export interface ChoiceListProps {
  view: StoryView;
  command: Command;
}

/** Only an option of the current passage the story view offers a step for can be chosen. */
export function ChoiceList({ view, command }: ChoiceListProps) {
  const { passage, next } = view;
  if (!passage) {
    return null;
  }
  const open =
    next !== null &&
    !next.blocked &&
    view.continuation === null &&
    passage.chosen === undefined;
  return (
    <ul aria-label="What you can do" className="space-y-3">
      {passage.options.map((option, index) => (
        <li key={`${String(passage.number)}:${String(index)}`}>
          {open ? (
            <PaidButton
              label={option.label}
              maximum={next.maximum}
              disabled={command.blocked}
              onSend={() => {
                command.send({
                  kind: 'choose',
                  passage: passage.number,
                  option: index,
                  maximum: next.maximum,
                });
              }}
            />
          ) : (
            <Button
              variant="outline"
              className="h-auto min-h-8 py-1 text-left whitespace-normal"
              disabled
            >
              {option.label}
            </Button>
          )}
          {option.risk && (
            <span className="text-muted-foreground block text-xs">
              {option.risk}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
