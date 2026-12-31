import type { InspectionSteps } from '@offscreen/story-play/schemas';

type Step = InspectionSteps[number];
export type Attempt = Step['attempts'][number];
export type ListedAttempt = ReturnType<typeof listAttempts>[number];

/** Every attempt of the story, oldest first, with the step it belongs to. */
export const listAttempts = (steps: InspectionSteps) =>
  steps.flatMap((step) => step.attempts.map((attempt) => ({ step, attempt })));

/** What the story's prepared step published, if it has one: that step has no attempt (SWB-44). */
export const preparedSetup = (steps: InspectionSteps) =>
  steps.find((step) => step.prepared)?.prepared;

/**
 * The picked attempt, or the latest one when there is no pick or the pick is not in the story
 * (SWB-6).
 */
export const chosenAttempt = (
  all: readonly ListedAttempt[],
  picked: string | undefined,
) => all.find((a) => a.attempt.attemptId === picked) ?? all.at(-1);

/** An attempt is still moving until it reaches one of these. */
const SETTLED = new Set(['published', 'failed', 'cancelled']);

export const isSettled = (attempt: Attempt) => SETTLED.has(attempt.state);
