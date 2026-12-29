import { vi } from 'vitest';
import type { StoryPromptState } from '../../src/hooks/use-story-prompt';

/** What a part is handed about the Story Prompt where none was read and nothing is typed. */
export const promptState = (
  over: Partial<StoryPromptState> = {},
): StoryPromptState => ({
  prompts: undefined,
  isReadFailed: false,
  isReading: false,
  reread: vi.fn(),
  draft: null,
  isChangedElsewhere: false,
  pending: null,
  outcome: null,
  blockedText: null,
  heldText: null,
  edit: vi.fn(),
  discard: vi.fn(),
  save: vi.fn(),
  undo: vi.fn(),
  keep: vi.fn(),
  ...over,
});
