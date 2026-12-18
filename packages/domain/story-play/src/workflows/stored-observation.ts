import type { StepObservation } from '@offscreen/agents/turn';

/** A stored `answer` or `proposals` step body, as `generateStep` wrote it. */
function isStoredObservation(value: unknown): value is StepObservation {
  if (typeof value !== 'object' || value === null) {
    return false;
  }
  const kind: unknown = Reflect.get(value, 'kind');
  const messages: unknown = Reflect.get(value, 'responseMessages');
  const calls: unknown = Reflect.get(value, 'calls');
  return (
    Array.isArray(messages) &&
    (kind === 'answer' || (kind === 'proposals' && Array.isArray(calls)))
  );
}

export function parseStoredObservation(json: string): StepObservation {
  const stored: unknown = JSON.parse(json);
  if (!isStoredObservation(stored)) {
    throw new Error('a stored step result is not an observation');
  }
  return stored;
}
