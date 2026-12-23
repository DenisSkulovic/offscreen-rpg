import { z } from 'zod';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { offsetArgument, PAGED } from '../../tools/paged-text.schema.js';
import { cutPage, MAX_PAGE_BYTES } from '../../tools/paged-text.rules.js';
import type { StoryTool, ToolScope } from '../../tools/story-tool.types.js';
import { refuse } from '../../tools/tool-refusal.rules.js';
import type { PublicationService } from './publication.service.js';

const passageOutput = z.object({
  number: z.number(),
  title: z.string().optional(),
  text: z.string(),
  next: z.number().optional(),
});

/** `passage_read`: a published passage of this story, as published (SP-54). */
export class PassageReadTool implements StoryTool {
  constructor(
    private readonly publication: Pick<PublicationService, 'readPublished'>,
  ) {}

  bind({ attempt }: ToolScope): Promise<LocalToolBinding[]> {
    return Promise.resolve([
      bindLocalTool(
        {
          name: 'passage_read',
          description: `Read a published passage of this story by its number. ${PAGED}`,
          kind: 'read',
          inputSchema: z.strictObject({
            number: z
              .int()
              .min(1)
              .describe(
                "The passage's number; the story's first passage is 1.",
              ),
            offset: offsetArgument,
          }),
          outputSchema: passageOutput,
          maxOutputBytes: MAX_PAGE_BYTES,
        },
        async (input) => {
          const passage = await this.publication.readPublished(
            attempt.storyId,
            input.number,
          );
          if (passage === undefined) {
            return refuse('not-found');
          }
          return {
            number: passage.number,
            ...(passage.title === '' ? {} : { title: passage.title }),
            ...cutPage(passage.text, input.offset),
          };
        },
      ),
    ]);
  }
}
