import { UNTITLED_STORY_TITLE } from '../schemas/stories.types.js';

/** STY-68: the length of a title taken from a Story Prompt, in code points. */
const PROMPT_TITLE_LIMIT = 60;

/** The marks of a heading, a quote, a list or emphasis that stand before the first word. */
const LEADING_MARKS = /^(?:[#>*_~ ]+|(?:-+|\+|\d{1,2}[.)])(?: |$))+/;

/** The marks of emphasis and code between the words. */
const PAIRED_MARKS = /\*|__|~~|`/g;

const words = new Intl.Segmenter(undefined, { granularity: 'word' });

/** A blank title reads as the fallback title. */
export const shownTitle = (title: string): string =>
  title.trim() === '' ? UNTITLED_STORY_TITLE : title;

/** The whole words of `line` within the limit; a first word that is longer is cut. */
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
  return kept === ''
    ? Array.from(line).slice(0, PROMPT_TITLE_LIMIT).join('')
    : kept.replace(/[\s\p{Pd},;:]+$/u, '');
}

/** STY-77: the first words of a Story Prompt. */
export function promptTitle(prompt: string): string {
  const line = prompt
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim()
    .replace(LEADING_MARKS, '')
    .replace(PAIRED_MARKS, '')
    .trim();
  return shownTitle(leadingWords(line));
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
