/*
 * The two best-effort reports of an attempt (SP-181, SP-182). They are the host's to supply and
 * the attempt's to call through `bestEffort`: a sink that fails or is absent changes nothing.
 */

/** One start or end of a durable activity; metadata only, never content. */
export interface ActivityDiagnostic {
  readonly activity: string;
  readonly phase: 'start' | 'end';
  readonly attemptId: string;
}

export type DiagnosticSink = (
  diagnostic: ActivityDiagnostic,
) => void | Promise<void>;
/** A piece of model output, as it arrives. */
export type PreviewSink = (
  attemptId: string,
  text: string,
) => void | Promise<void>;

/** Runs a report; its failure is swallowed so it never reaches paid work. */
export async function bestEffort(
  report: () => void | Promise<void>,
): Promise<void> {
  try {
    await report();
  } catch {
    // A lost report is never evidence and never changes an attempt.
  }
}
