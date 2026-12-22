import { z } from 'zod';
import {
  bindLocalTool,
  LocalToolRefusal,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/db';
import { readTexts } from '../text.js';
import { findPassage } from '../reads/passages.js';
import { MAX_PAGE_BYTES, offsetArgument, PAGED, pageOf } from './page.js';

const passageOutput = z.object({
  number: z.number(),
  title: z.string().optional(),
  text: z.string(),
  next: z.number().optional(),
});

/** `passage_read`: a published passage of this story, as published (SP-54). */
export function passageReadBinding(o: {
  readonly db: Db;
  readonly storyId: string;
}): LocalToolBinding {
  return bindLocalTool(
    {
      name: 'passage_read',
      description: `Read a published passage of this story by its number. ${PAGED}`,
      kind: 'read',
      inputSchema: z.strictObject({
        number: z
          .int()
          .min(1)
          .describe("The passage's number; the story's first passage is 1."),
        offset: offsetArgument,
      }),
      outputSchema: passageOutput,
      maxOutputBytes: MAX_PAGE_BYTES,
    },
    async (input) => {
      const { row, text } = await o.db.transaction(async (tx) => {
        const found = await findPassage(tx, o.storyId, input.number);
        const read =
          found === undefined
            ? undefined
            : (await readTexts(tx, o.storyId, [found.textId])).get(
                found.textId,
              );
        return { row: found, text: read };
      });
      if (row === undefined || text?.state !== 'present') {
        throw new LocalToolRefusal('recoverable', 'not-found');
      }
      return {
        number: row.number,
        ...(row.title === '' ? {} : { title: row.title }),
        ...pageOf(text.text, input.offset),
      };
    },
  );
}
