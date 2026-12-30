import { z } from 'zod';
import {
  bindLocalTool,
  cutPage,
  maxPageBytes,
  offsetArgument,
  pagingNote,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { READ_PAGE_UNITS } from '../../story/story-limits.types.js';
import type { StoryTool, ToolScope } from '../../tools/story-tool.types.js';
import { refuse } from '../../tools/tool-refusal.rules.js';
import type { PublishedPassageService } from './published-passage.service.js';

const passageOutput = z.object({
  number: z.number(),
  title: z.string().optional(),
  text: z.string(),
  next: z.number().optional(),
});

/** `passage_read`: a published passage of this story, as published; a setup has none (SP-54). */
export class PassageReadTool implements StoryTool {
  constructor(
    private readonly passages: Pick<PublishedPassageService, 'readPublished'>,
  ) {}

  bind({ attempt }: ToolScope): Promise<LocalToolBinding[]> {
    if (attempt.kind === 'setup') {
      return Promise.resolve([]);
    }
    return Promise.resolve([
      bindLocalTool(
        {
          name: 'passage_read',
          description: `Read a published passage of this story by its number. ${pagingNote(READ_PAGE_UNITS)}`,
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
          maxOutputBytes: maxPageBytes(READ_PAGE_UNITS),
        },
        async (input) => {
          // SP-405: nothing past the step's base.
          const passage =
            input.number > attempt.base
              ? undefined
              : await this.passages.readPublished(
                  attempt.storyId,
                  input.number,
                );
          if (passage === undefined) {
            return refuse('not-found');
          }
          return {
            number: passage.number,
            ...(passage.title === '' ? {} : { title: passage.title }),
            ...cutPage(passage.text, READ_PAGE_UNITS, input.offset),
          };
        },
      ),
    ]);
  }
}
