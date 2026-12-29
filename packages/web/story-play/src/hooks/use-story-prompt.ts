'use client';

import { useLeaveWarning } from '@offscreen/design-system';
import type { StoryPrompts, StoryView } from '@offscreen/story-play/schemas';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { storyPromptsOptions } from '../prompt-queries';
import { SENDING_TEXT, STALE_TEXT, UNSAVED_TEXT } from '../story-text';
import { type PromptChange, usePromptChange } from './use-prompt-change';

const LEAVE_WARNING =
  'Leaving this page drops your change to the Story Prompt. Leave anyway?';

/** A text that is not saved, and the revision that the change was begun from. */
interface Draft {
  ownerTag: string;
  text: string;
  revision: number;
}

/**
 * The Story Prompt of a story that has not begun: what is saved, what the participant typed over
 * it, and the commands on both. The typed text lives here, in memory only, so that no read,
 * refusal or failure takes it (SPW-90), and leaving the page asks first.
 */
export function useStoryPrompt({
  ownerTag,
  storyId,
  view,
}: {
  ownerTag: string;
  storyId: string;
  view: StoryView | undefined;
}) {
  const { read, isAsked } = useSavedPrompts(ownerTag, storyId, view);
  const prompts = read.data ?? undefined;
  const saved = prompts?.current;
  const change = usePromptChange({
    ownerTag,
    storyId,
    onSaved: (now) => {
      typed.rebase(now);
    },
  });
  const typed = useTypedText(ownerTag, saved, change.pending?.kind === 'save');
  const { draft } = typed;
  useLeaveWarning(draft && view ? LEAVE_WARNING : null);
  const isChangedElsewhere = isNewer(saved, draft, change.pending);
  const blockedText = whyBlocked(change.pending !== null, view, saved);

  return {
    prompts,
    isReadFailed: isAsked && read.isError,
    isReading: read.isFetching,
    reread: read.refetch,
    /** The changed text that is not saved, or `null`. */
    draft: draft?.text ?? null,
    isChangedElsewhere,
    pending: change.pending,
    outcome: stillSaid(change.outcome, draft, prompts),
    /** Why no command of the section can be pressed, the save included (SPW-93). */
    blockedText,
    /** Why the commands beside the save wait (SPW-98). */
    heldText: whyHeld(blockedText, draft),
    edit: (text: string) => {
      change.reset();
      typed.edit(text);
    },
    discard: () => {
      change.reset();
      typed.drop();
    },
    ...commandsOn({ send: change.send, draft, saved, isChangedElsewhere }),
  };
}

/** The saved prompts, asked only where the view lets them be changed, or while it lets nothing. */
function useSavedPrompts(
  ownerTag: string,
  storyId: string,
  view: StoryView | undefined,
) {
  const isAsked = isPromptAsked(view);
  const read = useQuery({
    ...storyPromptsOptions(ownerTag, storyId),
    enabled: isAsked,
  });
  return { read, isAsked };
}

/** What can be asked of the server about the prompt, each naming the revision decided on. */
function commandsOn({
  send,
  draft,
  saved,
  isChangedElsewhere,
}: {
  send: ReturnType<typeof usePromptChange>['send'];
  draft: Draft | null;
  saved: StoryPrompts['current'] | undefined;
  isChangedElsewhere: boolean;
}) {
  return {
    /** Names the revision begun from, or the one shown beside the text (SPW-99). */
    save: () => {
      if (draft && saved) {
        const { revision } = isChangedElsewhere ? saved : draft;
        send({ kind: 'save', revision, prompt: draft.text });
      }
    },
    undo: (earlier: NonNullable<StoryPrompts['earlier']>) => {
      if (saved) {
        const { revision } = saved;
        send({ kind: 'save', revision, prompt: earlier.prompt });
      }
    },
    keep: (setup: { setup: number; revision: number }) => {
      send({ kind: 'keep', ...setup });
    },
  };
}

/**
 * The saved text is one that the change was not begun from (SPW-99). The text that is being sent
 * may be read before its save is answered; that is this page's own change.
 */
const isNewer = (
  saved: StoryPrompts['current'] | undefined,
  draft: Draft | null,
  pending: PromptChange | null,
) =>
  draft !== null &&
  saved !== undefined &&
  saved.revision > draft.revision &&
  !(pending?.kind === 'save' && pending.prompt === saved.prompt);

/** Whoever may play is offered a change, except while a setup is being written (SP-373). */
const isPromptAsked = (view: StoryView | undefined) =>
  view?.setup !== undefined &&
  (view.setup.commands.changePrompt !== undefined ||
    view.continuation?.state === 'writing');

/** A change under way, or a view decided on another prompt than the one read (SPW-63). */
function whyBlocked(
  isSending: boolean,
  view: StoryView | undefined,
  saved: StoryPrompts['current'] | undefined,
): string | null {
  if (isSending) {
    return SENDING_TEXT;
  }
  const decidedOn = view?.setup?.commands.changePrompt?.revision;
  return decidedOn !== undefined && decidedOn !== saved?.revision
    ? STALE_TEXT
    : null;
}

/** The commands beside the save wait for the text in the field as well (SPW-98). */
const whyHeld = (blockedText: string | null, draft: Draft | null) =>
  blockedText ?? (draft ? UNSAVED_TEXT : null);

/** A doubt about a save stays only while a control still offers to save that text (SPW-100). */
function stillSaid(
  outcome: ReturnType<typeof usePromptChange>['outcome'],
  draft: Draft | null,
  prompts: StoryPrompts | undefined,
) {
  const isOver =
    outcome?.code === 'stillUnknown' &&
    outcome.sent !== undefined &&
    outcome.sent !== draft?.text &&
    outcome.sent !== prompts?.earlier?.prompt;
  return isOver ? null : outcome;
}

export type StoryPromptState = ReturnType<typeof useStoryPrompt>;

/** What was typed over the saved text, under the session that typed it. */
function useTypedText(
  ownerTag: string,
  saved: StoryPrompts['current'] | undefined,
  isSaving: boolean,
) {
  const [typed, setTyped] = useState<Draft | null>(null);
  const own = typed?.ownerTag === ownerTag ? typed : null;
  // While a save is under way the saved text is about to change, so what is typed stays.
  const isSaved = !isSaving && own !== null && own.text === saved?.prompt;
  if (isSaved) {
    setTyped(null);
  }
  const draft = isSaved ? null : own;
  return {
    draft,
    edit: (text: string) => {
      const revision = draft?.revision ?? saved?.revision;
      if (revision !== undefined) {
        setTyped({ ownerTag, text, revision });
      }
    },
    drop: () => {
      setTyped(null);
    },
    /** What was typed while a save was under way stays, begun from what was saved. */
    rebase: ({ revision, prompt }: StoryPrompts['current']) => {
      setTyped((now) =>
        now && now.text !== prompt ? { ...now, revision } : null,
      );
    },
  };
}
