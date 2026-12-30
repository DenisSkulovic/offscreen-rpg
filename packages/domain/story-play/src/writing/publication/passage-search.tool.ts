import { z } from 'zod';
import {
  bindLocalTool,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import { readQuery } from '@offscreen/document-collections';
import type { StoryTool, ToolScope } from '../../tools/story-tool.types.js';
import { refuse } from '../../tools/tool-refusal.rules.js';
import type { PublishedPassageService } from './published-passage.service.js';

/** Ten matches with their titles and excerpts, and the numbers of a search's unread passages. */
const MAX_OUTPUT_BYTES = 40 * 1024;
/** The longest query in any script, also escaped. */
const MAX_INPUT_BYTES = 8 * 1024;

const DESCRIPTION =
  'Find published passages of this story by words in their text, among those before the one you write. A match holds any of the words; passages with more of them come first, then those with more of them in one paragraph, then later ones. Words are compared as in library_search. Give a few telling words: names and things; for a word whose forms differ at the end, leave off its ending. A match is a lead: read the exact text with passage_read, from the offset given. found is how many passages match; at most 10 are listed, so add rarer words or use before to reach others. With next: older passages were not searched; pass it as before. No matches does not prove that it never happened.';

const searchOutput = z.object({
  matches: z.array(
    z.object({
      number: z.number(),
      title: z.string().optional(),
      offset: z.number(),
      excerpt: z.string(),
    }),
  ),
  found: z.number(),
  next: z.number().optional(),
  unread: z.array(z.number()).optional(),
});

/** `passage_search`: the story's own published passages by words in them; a setup has none (SP-54). */
export class PassageSearchTool implements StoryTool {
  constructor(
    private readonly passages: Pick<PublishedPassageService, 'searchPublished'>,
  ) {}

  bind({ attempt }: ToolScope): Promise<LocalToolBinding[]> {
    if (attempt.kind === 'setup') {
      return Promise.resolve([]);
    }
    return Promise.resolve([
      bindLocalTool(
        {
          name: 'passage_search',
          description: DESCRIPTION,
          kind: 'read',
          inputSchema: z.strictObject({
            query: z
              .string()
              .min(1)
              .max(1000)
              .describe('The words to look for.'),
            before: z
              .int()
              .min(2)
              .optional()
              .describe('Search only passages with a lower number.'),
          }),
          outputSchema: searchOutput,
          maxInputBytes: MAX_INPUT_BYTES,
          maxOutputBytes: MAX_OUTPUT_BYTES,
        },
        async ({ query, before }) => {
          const asked = readQuery(query);
          if (asked.kind !== 'ok') {
            return refuse('invalid_query');
          }
          // SP-405: nothing past the step's base.
          const next = attempt.base + 1;
          return searchOutput.parse(
            await this.passages.searchPublished(attempt.storyId, {
              words: asked.words,
              before: Math.min(before ?? next, next),
            }),
          );
        },
      ),
    ]);
  }
}
