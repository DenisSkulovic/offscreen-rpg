'use client';

import { Alert, AlertTitle, Badge, Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import { useId } from 'react';
import type { Command } from '../hooks/use-command';
import { noticeText } from '../story-text';

interface ChoiceListProps {
  view: StoryView;
  command: Command;
  /** The option whose refusal is told at it, or `null`. */
  refused?: number | null;
}

/**
 * Only an option of the current passage the story view offers a step for can be chosen. The click
 * is the participant's agreement; no amount is shown (SPW-14).
 */
export function ChoiceList({ view, command, refused = null }: ChoiceListProps) {
  const id = useId();
  const { passage, continuation } = view;
  if (!passage) {
    return null;
  }
  const next =
    continuation === null && passage.chosen === undefined ? view.next : null;
  const { pressed, status, notice } = command;
  const isPressed = (option: number) =>
    pressed?.kind === 'choose' &&
    pressed.passage === passage.number &&
    pressed.option === option;
  return (
    <ul aria-label="What you can do" className="space-y-3">
      {passage.options.map((option, index) => {
        const receivedId =
          passage.chosen === index ? `${id}-received` : undefined;
        const riskId = option.risk ? `${id}-risk-${String(index)}` : undefined;
        return (
          <li key={`${String(passage.number)}:${String(index)}`}>
            <Button
              variant="outline"
              size="choice"
              dir="auto"
              aria-describedby={
                [riskId, receivedId].filter(Boolean).join(' ') || undefined
              }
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
            {receivedId && (
              <Badge id={receivedId} variant="secondary" className="ms-2">
                Your choice was received
              </Badge>
            )}
            {option.risk && (
              <span
                id={riskId}
                dir="auto"
                className="block text-xs text-muted-foreground"
              >
                {option.risk}
              </span>
            )}
            {refused === index && notice && (
              <Alert role="alert">
                <AlertTitle>{noticeText(notice)}</AlertTitle>
              </Alert>
            )}
          </li>
        );
      })}
    </ul>
  );
}
