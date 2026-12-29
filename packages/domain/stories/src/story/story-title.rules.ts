import {
  storyTitleSchema,
  UNTITLED_STORY_TITLE,
} from '../schemas/stories.types.js';

/** STY-68: the length of a title taken from a Story Prompt, in code points. */
const PROMPT_TITLE_LIMIT = 60;

/** The marks of a heading, a quote, a list or emphasis that stand before the first word. */
const LEADING_MARKS = /^(?:[#>*_~ ]+|(?:-+|\+|\d{1,2}[.)])(?: |$))+/;

/** The marks of emphasis and code between the words. */
const PAIRED_MARKS = /\*|~~|`/g;

/** An underscore of emphasis: one that does not stand between two letters or digits. */
const LOOSE_UNDERSCORES = /(?<![\p{L}\p{M}\p{N}])_+|_+(?![\p{L}\p{N}])/gu;

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** A blank title reads as the fallback title. */
export const shownTitle = (title: string): string =>
  title.trim() === '' ? UNTITLED_STORY_TITLE : title;

/**
 * The whole words of `line` within the limit. A first word that is longer is cut, also one behind
 * a quotation mark or a dash, which alone would name nothing.
 */
function leadingWords(line: string): string {
  let kept = '';
  let length = 0;
  for (const { segment } of words.segment(line)) {
    length += Array.from(segment).length;
    if (length > PROMPT_TITLE_LIMIT) {
      break;
    }
    kept += segment;
  }
  return /[\p{L}\p{N}\p{S}]/u.test(kept)
    ? kept.replace(/[\s\p{Pd},;:]+$/u, '')
    : Array.from(line).slice(0, PROMPT_TITLE_LIMIT).join('');
}

/** STY-77: the first words of a Story Prompt. */
export function promptTitle(prompt: string): string {
  const line = prompt
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()
    .replace(LEADING_MARKS, '')
    .replace(PAIRED_MARKS, '')
    .replace(LOOSE_UNDERSCORES, '')
    .trim();
  // What could not be a title, as words that show nothing, names nothing.
  const title = storyTitleSchema.safeParse(leadingWords(line));
  return title.success ? title.data : UNTITLED_STORY_TITLE;
}

/** STY-78: the title after the prompt changed; one that did not come from the prompt stays. */
export function followingTitle(
  title: string,
  previousPrompt: string,
  nextPrompt: string,
): string {
  const derived =
    title === UNTITLED_STORY_TITLE || title === promptTitle(previousPrompt);
  return derived ? promptTitle(nextPrompt) : title;
}
