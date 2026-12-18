import type { StepObservation } from '@offscreen/agents/turn';
import { z } from 'zod';
import type { SettleStepInput } from './settle.js';

const OBSERVATION_KINDS: ReadonlySet<string> = new Set([
  'answer',
  'proposals',
  'refused',
  'failed',
  'unknown',
  'cancelled',
]);

/** The Models lane and the turn loop share one observation shape; its `object` is opaque to the lane. */
function isStepObservation(value: {
  kind: string;
  object?: unknown;
}): value is StepObservation {
  return (
    OBSERVATION_KINDS.has(value.kind) &&
    (value.kind !== 'answer' ||
      value.object === undefined ||
      z.json().safeParse(value.object).success)
  );
}

/** The lane's result as the observation the turn loop takes. */
export function asStepObservation(result: {
  kind: string;
  object?: unknown;
}): StepObservation {
  if (!isStepObservation(result)) {
    throw new TypeError('the Models lane returned an unknown step observation');
  }
  return result;
}

/** The settled outcome of a stored answer or proposals; undefined for any other result. */
export function storedOutcome(
  result: { kind: string } | undefined,
  stored: { digest: string } | null | undefined,
): SettleStepInput['outcome'] | undefined {
  return stored && (result?.kind === 'answer' || result?.kind === 'proposals')
    ? { status: result.kind, resultDigest: stored.digest }
    : undefined;
}

/** A tool's input schema as JSON Schema; a writer tool schema is a zod schema. */
export function zodJsonSchema(schema: unknown) {
  if (!(schema instanceof z.ZodType)) {
    throw new Error('a writer tool input schema must be a zod schema');
  }
  return z.toJSONSchema(schema);
}
