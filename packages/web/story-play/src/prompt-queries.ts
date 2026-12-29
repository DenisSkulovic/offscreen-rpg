import {
  changedPromptSchema,
  type StoryPrompts,
  storyPromptsSchema,
} from '@offscreen/story-play/schemas';
import { requestJson } from '@offscreen/web-http';
import { queryOptions } from '@tanstack/react-query';
import { readRequest, storyPath, storyPromptsKey } from './queries';
import { isStoryRefusal } from './refusals';
import { acknowledgementSchema } from './wire';

/**
 * The Story Prompts of a story that has not begun, `null` for whoever may not play it (SPW-89). A
 * refusal here says nothing of the story, which may still be readable.
 */
export const storyPromptsOptions = (ownerTag: string, storyId: string) =>
  queryOptions({
    queryKey: storyPromptsKey(ownerTag, storyId),
    queryFn: async ({ signal }): Promise<StoryPrompts | null> => {
      try {
        return await requestJson({
          ...readRequest(
            ownerTag,
            `${storyPath(storyId)}/prompts`,
            storyPromptsSchema,
          ),
          signal,
        });
      } catch (error) {
        if (isStoryRefusal(error)) {
          return null;
        }
        throw error;
      }
    },
  });

/** A change that starts nothing and costs nothing, answered at once. */
const changeRequest = (ownerTag: string, path: string, body: object) => ({
  ...readRequest(ownerTag, path, acknowledgementSchema),
  method: 'POST' as const,
  body,
});

/** Saves the Story Prompt in place of the revision that the change was begun from (SPW-99). */
export const postPrompt = (
  ownerTag: string,
  storyId: string,
  body: { revision: number; prompt: string },
) =>
  requestJson({
    ...changeRequest(ownerTag, `${storyPath(storyId)}/prompt`, body),
    schema: changedPromptSchema,
  });

export const postKeep = (
  ownerTag: string,
  storyId: string,
  { setup, revision }: { setup: number; revision: number },
) =>
  requestJson(
    changeRequest(
      ownerTag,
      `${storyPath(storyId)}/setups/${String(setup)}/keep`,
      { revision },
    ),
  );
