'use client';

import { Alert, AlertTitle, Badge, Button } from '@offscreen/design-system';
import type { StoryView } from '@offscreen/story-play/schemas';
import type { ComponentProps } from 'react';
import { useId } from 'react';
import type { Command } from '../hooks/use-command';
import type { NoticeCode } from '../refusals';
import { optionLook } from '../option-look';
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
      {passage.options.map((option, index) => (
        <ChoiceOption
          key={`${String(passage.number)}:${String(index)}`}
          option={option}
          isReceived={passage.chosen === index}
          refusal={refused === index ? notice : null}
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
        />
      ))}
    </ul>
  );
}

type ChoiceOptionProps = Pick<
  ComponentProps<typeof Button>,
  'pending' | 'focusableWhenDisabled' | 'disabled' | 'onClick'
> & {
  option: NonNullable<StoryView['passage']>['options'][number];
  isReceived: boolean;
  refusal: NoticeCode | null;
};

/** One option: its button, and the words that are read with it. */
function ChoiceOption({
  option,
  isReceived,
  refusal,
  ...button
}: ChoiceOptionProps) {
  const id = useId();
  const receivedId = isReceived ? `${id}-received` : undefined;
  const riskId = option.risk ? `${id}-risk` : undefined;
  return (
    <li>
      <Button
        variant="outline"
        size="choice"
        dir="auto"
        {...optionLook(option.style)}
        aria-describedby={
          [riskId, receivedId].filter(Boolean).join(' ') || undefined
        }
        {...button}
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
      {refusal && (
        <Alert role="alert">
          <AlertTitle>{noticeText(refusal)}</AlertTitle>
        </Alert>
      )}
    </li>
  );
}
