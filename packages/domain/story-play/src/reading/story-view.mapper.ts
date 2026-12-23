import type { storyAttempt, storyPassage } from '../db/tables/progression.js';
import { activityOf } from '../schemas/proposal.js';
import type { Illustration } from '../schemas/responses.js';
import { FAILURE_REASONS, type StepState } from '../schemas/shapes.js';
import { captureSchema, optionsSchema } from '../story/stored.schema.js';
import type {
  ContentState,
  Passage,
  PassageSummary,
} from './story-view.types.js';

const PREVIEW_UNITS = 160;

export type AttemptRow = typeof storyAttempt.$inferSelect;
export type PassageRow = typeof storyPassage.$inferSelect;

/** What the text store holds under a text id of the story. */
export interface TextRead {
  readonly state: 'present' | 'erased' | 'missing' | 'corrupt';
  readonly text?: string | undefined;
}

const readText = (read: TextRead | undefined): string | undefined =>
  read?.state === 'present' ? read.text : undefined;

/** A text the store does not report as present with its words, or as erased, is corrupt. */
function contentState(read: TextRead | undefined): ContentState {
  if (readText(read) !== undefined) {
    return 'present';
  }
  return read?.state === 'erased' ? 'erased' : 'corrupt';
}

/** A step that is still being written shows what its recorded calls say it is doing (SP-92). */
export const isWriting = ({ state }: Pick<AttemptRow, 'state'>): boolean =>
  state !== 'published' && state !== 'failed' && state !== 'fenced';

/** A step's state from its latest attempt (SP-18, SP-46); published or absent is not shown. */
export function toStepState(
  attempt: Pick<AttemptRow, 'id' | 'state' | 'failureReason'>,
  maximum: string,
  calls: readonly string[],
): StepState | undefined {
  switch (attempt.state) {
    case 'published':
      return undefined;
    case 'failed':
    case 'fenced':
      // Fencing is a cancellation: the attempt reads as failed with reason `cancelled` (SP-85).
      return {
        state: 'failed',
        reason:
          FAILURE_REASONS.find((r) => r === attempt.failureReason) ??
          'cancelled',
        retry: { attemptId: attempt.id, maximum },
      };
    default:
      return { state: 'writing', activity: activityOf(calls) };
  }
}

/** A passage names the profile its step captured (SP-84). */
function toProfile(row: PassageRow, capture: unknown): Passage['profile'] {
  // An unparsable capture is an integrity failure, not a reason to guess.
  const parsed = captureSchema.parse(capture);
  return { id: parsed.profile.profileId, revision: row.profileRevision };
}

/** One stored passage as published, with the option chosen from it (SP-95). */
export function toPassage(stored: {
  readonly row: PassageRow;
  readonly text: TextRead | undefined;
  readonly chosen: number | undefined;
  readonly capture: unknown;
  readonly illustration: Illustration | undefined;
}): Passage {
  const { row, text, chosen, illustration } = stored;
  return {
    number: row.number,
    ...(row.title === '' ? {} : { title: row.title }),
    text: readText(text) ?? '',
    content: contentState(text),
    options: optionsSchema.parse(row.options),
    ...(chosen === undefined ? {} : { chosen }),
    profile: toProfile(row, stored.capture),
    edition: row.libraryEdition ?? 0,
    publishedAt: new Date(row.publishedAt).toISOString(),
    ...(illustration && { illustration }),
  };
}

export function toPassageSummary(
  row: PassageRow,
  text: TextRead | undefined,
): PassageSummary {
  const words = readText(text);
  const preview =
    words === undefined
      ? '(unavailable)'
      : words.slice(0, PREVIEW_UNITS) || '(empty)';
  return {
    number: row.number,
    ...(row.title === '' ? {} : { title: row.title }),
    preview,
    options: optionsSchema.parse(row.options),
    publishedAt: new Date(row.publishedAt).toISOString(),
  };
}
