import type { StepObservation } from '@offscreen/agents/turn';

function isObservation(
  value: unknown,
  kind: unknown,
): value is StepObservation {
  return (
    typeof value === 'object' &&
    value !== null &&
    Array.isArray(Reflect.get(value, 'responseMessages')) &&
    (kind === 'answer' ||
      (kind === 'proposals' && Array.isArray(Reflect.get(value, 'calls'))))
  );
}

/** A stored `answer` or `proposals` step body, as the model call kept it. */
export function observationOf(json: string): StepObservation {
  const stored: unknown = JSON.parse(json);
  const kind: unknown =
    typeof stored === 'object' && stored !== null
      ? Reflect.get(stored, 'kind')
      : undefined;
  if (!isObservation(stored, kind)) {
    throw new Error('a stored step result is not an observation');
  }
  return stored;
}
