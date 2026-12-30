import type {
  storyAttempt,
  storyPassage,
} from '../db/tables/progression.table.js';
import { readScene } from '../schemas/look.rules.js';
import { toActivity } from '../schemas/proposal.rules.js';
import type {
  Illustration,
  Passage,
  PassageSummary,
  SetupState,
  SetupView,
} from '../schemas/responses.schema.js';
import type { Picture } from '@offscreen/illustrations/schemas';
import { FAILURE_REASONS, type StepState } from '../schemas/shapes.schema.js';
import type { StepKind } from '../story/story-play.types.js';
import { captureSchema, optionsSchema } from '../story/stored.schema.js';
import {
  contentState,
  readText,
  type TextRead,
} from '../story/stored-text.rules.js';

const PREVIEW_UNITS = 160;

export type AttemptRow = typeof storyAttempt.$inferSelect;
export type PassageRow = typeof storyPassage.$inferSelect;

/**
 * What a story began with, or is to begin with: its opening step, else its latest setup step, with
 * its current setup, whether its latest passage ends it and, until a passage is published, the step's
 * latest attempt.
 */
export interface BeginningRow {
  readonly storyId: string;
  readonly kind: StepKind;
  readonly setupNumber: number | null;
  readonly configurationRevision: number;
  readonly currentSetup: number | null;
  readonly capture: unknown;
  readonly publishedPassage: number | null;
  readonly ended: boolean;
  readonly attempt: Pick<AttemptRow, 'id' | 'state' | 'failureReason'> | null;
}

/** A step that is still being written shows what its recorded calls say it is doing (SP-92). */
export const isWriting = ({ state }: Pick<AttemptRow, 'state'>): boolean =>
  state !== 'published' && state !== 'failed' && state !== 'fenced';

/** SP-378: a setup being written comes first, then the current one, whatever failed beside it. */
export function toSetupState({
  attempt,
  currentSetup,
}: Pick<BeginningRow, 'attempt' | 'currentSetup'>): SetupState {
  if (attempt !== null && isWriting(attempt)) {
    return 'being_set_up';
  }
  return currentSetup === null ? 'setup_failed' : 'set_up';
}

/** What each command names that is possible while no setup is being written (SP-373). */
export function toSetupCommands({
  stepId,
  revision,
  current,
  decisionOpen,
}: {
  /** The latest setup step. */
  readonly stepId: string;
  /** The current revision of the Story Prompt. */
  readonly revision: number;
  readonly current: number | null;
  readonly decisionOpen: boolean;
}): SetupView['commands'] {
  const always = {
    requestSetup: { stepId, revision },
    changePrompt: { revision },
  };
  if (current === null) {
    return always;
  }
  return decisionOpen
    ? { ...always, keepSetup: { setup: current, revision } }
    : {
        ...always,
        beginStory: { setup: current, revision },
      };
}

/**
 * A step's state from its latest attempt (SP-18, SP-46); published or absent is not shown. A
 * failed one carries its retry only where it may be tried again.
 */
export function toStepState(
  attempt: Pick<AttemptRow, 'id' | 'state' | 'failureReason'>,
  mayRetry: boolean,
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
        ...(mayRetry && { retry: { attemptId: attempt.id } }),
      };
    default:
      return { state: 'writing', activity: toActivity(calls) };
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
  readonly pictures?: Picture[] | undefined;
}): Passage {
  const { row, text, chosen, illustration, pictures } = stored;
  const scene = readScene(row.scene);
  return {
    number: row.number,
    ...(row.title === '' ? {} : { title: row.title }),
    text: readText(text) ?? '',
    content: contentState(text),
    options: optionsSchema.parse(row.options),
    ...(row.ends && { ends: true as const }),
    ...(scene && { scene }),
    ...(chosen === undefined ? {} : { chosen }),
    profile: toProfile(row, stored.capture),
    edition: row.libraryEdition ?? 0,
    publishedAt: new Date(row.publishedAt).toISOString(),
    ...(illustration && { illustration }),
    ...(pictures && { pictures }),
  };
}

export function toPassageSummary(
  row: PassageRow,
  text: TextRead | undefined,
  pictures?: number,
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
    ...(row.ends && { ends: true as const }),
    publishedAt: new Date(row.publishedAt).toISOString(),
    ...(pictures === undefined ? {} : { pictures }),
  };
}
