// An illustration's prompt: derived from the published passage's text when the job is prepared,
// never stored, never from erased, missing or corrupt text (SP-214).
import { and, eq } from 'drizzle-orm';
import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import { storyPassage } from '../db/tables/progression.js';
import { ILLUSTRATION_SIZE } from '../illustration.js';
import { readTexts } from '../text.js';
import type {
  IllustrationActivityDeps,
  IllustrationRow,
} from './illustration-job.js';

const PROMPT_PREFIX = 'Illustration of this story passage: ';
/** PIX-20: a prompt is at most this many UTF-8 bytes. */
const PROMPT_MAX_BYTES = 2000;

/** A control character other than a line feed is not a prompt character (PIX-5). */
const plainOf = (text: string): string =>
  Array.from(text, (char) => {
    const code = char.codePointAt(0) ?? 0;
    return (code < 0x20 && code !== 0x0a) || code === 0x7f ? ' ' : char;
  }).join('');

/** The prefix and text cut to the prompt bound at a character boundary. */
function cut(text: string): string {
  const bytes = Buffer.from(PROMPT_PREFIX + plainOf(text), 'utf8');
  let end = Math.min(bytes.length, PROMPT_MAX_BYTES);
  while (end > 0 && end < bytes.length && ((bytes[end] ?? 0) & 0xc0) === 0x80) {
    end -= 1;
  }
  return bytes.subarray(0, end).toString('utf8');
}

/** The job to send for the passage; none when its text is not present or the generator refuses the prompt. */
export async function prepareJob(
  deps: IllustrationActivityDeps,
  row: IllustrationRow,
  generator: ImageGenerator,
): Promise<PreparedImageJob | undefined> {
  const [passage] = await deps.db
    .select({ textId: storyPassage.textId })
    .from(storyPassage)
    .where(
      and(
        eq(storyPassage.storyId, row.storyId),
        eq(storyPassage.number, row.passageNumber),
      ),
    );
  const found =
    passage &&
    (await readTexts(deps.db, row.storyId, [passage.textId])).get(
      passage.textId,
    );
  if (found?.state !== 'present' || found.text.trim() === '') {
    return undefined;
  }
  try {
    return generator.prepare({ prompt: cut(found.text), ...ILLUSTRATION_SIZE });
  } catch {
    return undefined;
  }
}
