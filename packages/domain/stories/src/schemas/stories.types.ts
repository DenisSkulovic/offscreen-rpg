// Browser-safe Stories definitions. No import: no server module.

export const STORY_LIMITS = {
  /** Operation bound in UTF-16 code units; the table bounds code points (stricter here, never looser). */
  directionUnits: 24000,
  titleCodePoints: 200,
  keyChars: 128,
  maxReferences: 4,
} as const;

export const STORY_LIST_LIMITS = {
  defaultPage: 20,
  maxPage: 50,
  cursorChars: 512,
} as const;

/** The server fallback for a story without a title. */
export const UNTITLED_STORY_TITLE = 'Untitled story';
