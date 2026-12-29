'use client';

import { useLeaveWarning } from '@offscreen/design-system';
import type { StoryPrompts, StoryView } from '@offscreen/story-play/schemas';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { storyPromptsOptions } from '../prompt-queries';
import { usePromptChange } from './use-prompt-change';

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
  const read = useQuery({
    ...storyPromptsOptions(ownerTag, storyId),
    enabled: view?.setup !== undefined,
  });
  const prompts = read.data ?? undefined;
  const saved = prompts?.current;
  const typed = useTypedText(ownerTag, saved);
  const { draft } = typed;
  const change = usePromptChange({ ownerTag, storyId, onSaved: typed.rebase });
  useLeaveWarning(draft && view ? LEAVE_WARNING : null);
  const isChangedElsewhere = isNewer(saved, draft);

  return {
    prompts,
    isReadFailed: read.isError && !prompts,
    isReading: read.isFetching,
    reread: read.refetch,
    /** The changed text that is not saved, or `null`. */
    draft: draft?.text ?? null,
    isChangedElsewhere,
    pending: change.pending,
    outcome: change.outcome,
    edit: (text: string) => {
      change.reset();
      typed.edit(text);
    },
    discard: () => {
      change.reset();
      typed.drop();
    },
    /** Names the revision begun from, or the one shown beside the text (SPW-99). */
    save: () => {
      if (draft && saved) {
        const { revision } = isChangedElsewhere ? saved : draft;
        change.send({ kind: 'save', revision, prompt: draft.text });
      }
    },
    undo: (earlier: NonNullable<StoryPrompts['earlier']>) => {
      if (saved) {
        const { revision } = saved;
        const { prompt } = earlier;
        change.send({ kind: 'save', revision, prompt, undo: true });
      }
    },
    keep: (setup: { setup: number; revision: number }) => {
      change.send({ kind: 'keep', ...setup });
    },
  };
}

/** The saved text is one that the change was not begun from (SPW-99). */
const isNewer = (
  saved: StoryPrompts['current'] | undefined,
  draft: Draft | null,
) => draft !== null && saved !== undefined && saved.revision > draft.revision;

export type StoryPromptState = ReturnType<typeof useStoryPrompt>;

/** What was typed over the saved text, under the session that typed it. */
function useTypedText(
  ownerTag: string,
  saved: StoryPrompts['current'] | undefined,
) {
  const [typed, setTyped] = useState<Draft | null>(null);
  const draft =
    typed?.ownerTag === ownerTag && typed.text !== saved?.prompt ? typed : null;
  return {
    draft,
    edit: (text: string) => {
      const revision = draft?.revision ?? saved?.revision;
      if (revision !== undefined) {
        setTyped(text === saved?.prompt ? null : { ownerTag, text, revision });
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
