import { bestEffort } from '../inspection/index.js';
import type { AttemptDeps, DiagnosticEvent } from './deps.js';

/** SP-182: reports an activity's start or end; a failing or absent sink changes nothing. */
export function reportActivity(
  deps: AttemptDeps,
  event: DiagnosticEvent,
): Promise<void> {
  const sink = deps.diagnostics;
  return sink === undefined ? Promise.resolve() : bestEffort(() => sink(event));
}

/** SP-181: offers model output to the preview; a failing or absent sink changes nothing. */
export function reportPreview(
  deps: AttemptDeps,
  attemptId: string,
  text: string,
): Promise<void> {
  const sink = deps.preview;
  return sink === undefined
    ? Promise.resolve()
    : bestEffort(() => sink(attemptId, text));
}
