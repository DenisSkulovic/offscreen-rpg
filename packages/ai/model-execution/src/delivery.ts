// What a replay of an accepted call may return (MEX-17).
import { readTexts } from '@offscreen/text-versioning/store';
import { noteUnresolved } from './telemetry.js';
import type { Call, ModelCallResult } from './types.js';

/** The committed result of the call, only while its text is present and not erased (MEX-17). */
export async function resolveAccepted({
  deps,
  input,
  row,
}: Call): Promise<ModelCallResult> {
  const { resultTextId, resultDigest } = row;
  const [found] =
    resultTextId === null
      ? []
      : await readTexts(deps.db, input.scope.id, [resultTextId]);
  if (
    resultDigest === null ||
    found?.state !== 'present' ||
    found.text === undefined
  ) {
    noteUnresolved('result-unavailable');
    return { kind: 'held' };
  }
  return {
    kind: 'accepted',
    callId: row.id,
    digest: resultDigest,
    resultText: found.text,
  };
}
