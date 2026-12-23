import { UNTITLED_STORY_TITLE } from '../schemas/stories.schema.js';

/** A blank title reads as the fallback title. */
export const shownTitle = (title: string): string =>
  title.trim() === '' ? UNTITLED_STORY_TITLE : title;
