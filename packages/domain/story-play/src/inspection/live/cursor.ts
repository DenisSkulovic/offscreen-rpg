import { devCursorPattern } from '../../schemas/dev-stream.js';
import type { DevCursor } from './stream.js';

export function parseCursor(value: string | undefined): DevCursor | null {
  const match = value === undefined ? null : devCursorPattern.exec(value);
  const attemptId = match?.[1];
  const step = match?.[2];
  const effect = match?.[3];
  if (attemptId === undefined || step === undefined || effect === undefined) {
    return null;
  }
  return { attemptId, step: Number(step), effect: Number(effect) };
}
