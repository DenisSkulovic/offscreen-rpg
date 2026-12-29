'use client';

import { isOwnerRefusal } from '@offscreen/web-http';
import {
  type QueryClient,
  useMutation,
  useQueryClient,
} from '@tanstack/react-query';
import type { StoryPrompts } from '@offscreen/story-play/schemas';
import { positionOf } from '../command-resolution';
import { postKeep, postPrompt } from '../prompt-queries';
import { storyPromptsKey, storyViewOptions } from '../queries';
import { isDefinitive, refusalNotice } from '../refusals';
import type { ChangeCode } from '../story-text';

export type PromptChange =
  | { kind: 'save'; revision: number; prompt: string; undo?: true }
  | { kind: 'keep'; setup: number; revision: number };

interface Target {
  client: QueryClient;
  ownerTag: string;
  storyId: string;
}

/** The story as this session last read it. */
const readSnapshot = ({ client, ownerTag, storyId }: Target) =>
  client.getQueryData(storyViewOptions(ownerTag, storyId).queryKey);

const readPrompts = ({ client, ownerTag, storyId }: Target) =>
  client.getQueryData<StoryPrompts | null>(storyPromptsKey(ownerTag, storyId));

/** The view and, below its key, the prompts; awaited, so no control acts on what was before. */
const refresh = ({ client, ownerTag, storyId }: Target) =>
  client.invalidateQueries({
    queryKey: storyViewOptions(ownerTag, storyId).queryKey,
  });

/** Whether what was read since shows the change made, though its answer was lost (SPW-100). */
function isDone(target: Target, change: PromptChange): boolean {
  if (change.kind === 'save') {
    return readPrompts(target)?.current.prompt === change.prompt;
  }
  const story = readSnapshot(target);
  return story?.kind === 'story' && story.view.setup?.decisionOpen === false;
}

function send({ ownerTag, storyId }: Target, change: PromptChange) {
  return change.kind === 'save'
    ? postPrompt(ownerTag, storyId, {
        revision: change.revision,
        prompt: change.prompt,
      }).then(({ revision }) => ({ revision, prompt: change.prompt }))
    : postKeep(ownerTag, storyId, change).then(() => undefined);
}

/** A refusal in its words; without an answer, what the story read since shows. */
function afterFailure(
  target: Target,
  wanted: PromptChange,
  error: unknown,
): { code: ChangeCode | null; saved: StoryPrompts['current'] | undefined } {
  if (isDefinitive(error)) {
    const code =
      error.code === 'setup_too_large' ? 'setupTooLarge' : refusalNotice(error);
    return { code, saved: undefined };
  }
  if (!isDone(target, wanted)) {
    return { code: 'stillUnknown', saved: undefined };
  }
  const saved =
    wanted.kind === 'save' ? readPrompts(target)?.current : undefined;
  return { code: null, saved };
}

/**
 * Sends a changed Story Prompt or keeps the setup, once for each press. A repeat changes nothing,
 * so no record of it is made (SPW-100). The result says what was saved, or why nothing was.
 */
async function change(target: Target, wanted: PromptChange) {
  let saved: StoryPrompts['current'] | undefined;
  try {
    saved = await send(target, wanted);
  } catch (error) {
    if (isOwnerRefusal(error)) {
      throw error;
    }
    // The change may have committed: the story is read again in either case.
    await refresh(target).catch(() => undefined);
    return afterFailure(target, wanted, error);
  }
  // Shown at once, also where the read that follows fails.
  if (saved) {
    target.client.setQueryData(
      storyPromptsKey(target.ownerTag, target.storyId),
      (read: StoryPrompts | null | undefined) =>
        read && { ...read, current: saved },
    );
  }
  await refresh(target).catch(() => undefined);
  return { code: null, saved };
}

export function usePromptChange({
  ownerTag,
  storyId,
  onSaved,
}: {
  ownerTag: string;
  storyId: string;
  onSaved: (saved: StoryPrompts['current']) => void;
}) {
  const client = useQueryClient();
  const target = { client, ownerTag, storyId };
  const submit = useMutation({
    mutationFn: async (wanted: PromptChange) => {
      const wasOpen = isDecisionOpenIn(target);
      const result = await change(target, wanted);
      return {
        kind: wanted.kind,
        saved: result.saved,
        result: {
          code: result.code,
          wasOpen,
          isOpen: isDecisionOpenIn(target),
        },
        position: positionOf(readSnapshot(target)),
      };
    },
    onSuccess: ({ saved }) => {
      if (saved) {
        onSaved(saved);
      }
    },
  });
  const { data } = submit;
  const isStillTrue =
    data !== undefined &&
    (data.result.code === 'stillUnknown' ||
      data.position === positionOf(readSnapshot(target)));
  return {
    pending: submit.isPending ? submit.variables : null,
    outcome: isStillTrue ? { kind: data.kind, ...data.result } : null,
    send: (wanted: PromptChange) => {
      if (!submit.isPending) {
        submit.mutate(wanted);
      }
    },
    /** Forgets what the last change left to say; one under way is still followed. */
    reset: () => {
      if (!submit.isPending) {
        submit.reset();
      }
    },
  };
}

function isDecisionOpenIn(target: Target): boolean {
  const story = readSnapshot(target);
  return story?.kind === 'story' && story.view.setup?.decisionOpen === true;
}
