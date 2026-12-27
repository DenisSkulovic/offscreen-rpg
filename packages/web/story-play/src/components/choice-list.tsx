'use client';

import { Badge, Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import type { Command } from '../hooks/use-command';

interface ChoiceListProps {
  view: StoryView;
  command: Command;
}

/**
 * Only an option of the current passage the story view offers a step for can be chosen. The click
 * is the participant's agreement; no amount is shown (SPW-14).
 */
export function ChoiceList({ view, command }: ChoiceListProps) {
  const { passage, continuation } = view;
  if (!passage) {
    return null;
  }
  const next =
    continuation === null && passage.chosen === undefined ? view.next : null;
  const { pressed, status } = command;
  const isPressed = (option: number) =>
    pressed?.kind === 'choose' &&
    pressed.passage === passage.number &&
    pressed.option === option;
  return (
    <ul aria-label="What you can do" className="space-y-3">
      {passage.options.map((option, index) => (
        <li key={`${String(passage.number)}:${String(index)}`}>
          <Button
            variant="outline"
            size="choice"
            dir="auto"
            pending={status === 'sending' && isPressed(index)}
            focusableWhenDisabled={isPressed(index)}
            disabled={next === null || status !== 'idle'}
            onClick={() => {
              if (next) {
                command.send({
                  kind: 'choose',
                  passage: passage.number,
                  option: index,
                  maximum: next.maximum,
                });
              }
            }}
          >
            {option.label}
          </Button>
          {passage.chosen === index && (
            <Badge variant="secondary" className="ms-2">
              Your choice was received
            </Badge>
          )}
          {option.risk && (
            <span dir="auto" className="block text-xs text-muted-foreground">
              {option.risk}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}
