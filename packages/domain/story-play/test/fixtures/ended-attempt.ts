// The stored records of one ended attempt, as the trace of it reads them (SP-481 to SP-485).
import type { AttemptView } from '@offscreen/usage/composition';
import type {
  ModelCallRecord,
  TracedRecords,
} from '../../src/attempts/attempt-trace.types.js';
import { ATTEMPT, OPERATION, STORY } from './illustration-fixtures.js';

/** This many seconds after the attempt began. */
export const at = (seconds: number) =>
  new Date(Date.UTC(2027, 0, 1) + seconds * 1000).toISOString();
export const msAt = (seconds: number) => Date.parse(at(seconds));

const STEP = '00000000-0000-4000-8000-0000000000c1';
export const PROFILE = '00000000-0000-4000-8000-0000000000d1';

export const modelCallRow = (
  over: Partial<ModelCallRecord> = {},
): ModelCallRecord => ({
  ordinal: 1,
  state: 'accepted',
  try: 1,
  recordedAt: at(1),
  usageAttemptId: 'usage-1',
  tokens: { input: 100, output: 20, cachedInput: 40, reasoning: 5 },
  stopReason: 'tool-calls',
  settledFromRecord: false,
  ...over,
});

export const usageAttempt = (over: Partial<AttemptView> = {}): AttemptView => ({
  attemptId: 'usage-1',
  attemptKey: 'key',
  source: 'llm',
  provider: 'scripted',
  item: 'scripted/model',
  host: null,
  state: 'settled',
  amountMicrousd: 900n,
  effectId: null,
  costUsd: '0.0015',
  costMicrousd: 1500n,
  costBasis: 'reported',
  measurements: null,
  settledBy: 'runtime',
  authorizedAt: at(2),
  endedAt: at(4),
  ...over,
});

interface Given extends Partial<Omit<TracedRecords, 'ended'>> {
  readonly attempt?: Partial<TracedRecords['ended']['attempt']>;
  readonly capture?: unknown;
  readonly attempts?: readonly AttemptView[];
}

/** A published attempt of one model call, unless the case says otherwise. */
export function endedRecords({
  attempt,
  capture = { profile: { profileId: 'p', revisionId: PROFILE } },
  attempts = [usageAttempt()],
  ...given
}: Given = {}): TracedRecords {
  return {
    modelCalls: [modelCallRow()],
    ending: { outcome: 'published' },
    ...given,
    ended: {
      attempt: {
        id: ATTEMPT,
        storyId: STORY,
        stepId: STEP,
        number: 2,
        state: 'published',
        failureReason: null,
        actorId: 'actor',
        operationId: OPERATION,
        capMicrousd: 1,
        executionRef: 'run-1',
        cancelRequestedAt: null,
        startDeadline: at(60),
        proposal: null,
        createdAt: at(-60),
        startedAt: at(0),
        updatedAt: at(10),
        recoveryExaminedAt: at(-60),
        ...attempt,
      },
      step: {
        id: STEP,
        storyId: STORY,
        base: 0,
        kind: 'opening',
        setupNumber: null,
        configurationRevision: 1,
        capture,
        publishedPassage: null,
        createdAt: at(-60),
      },
      operation: { mode: 'scripted', attempts },
    },
  };
}
