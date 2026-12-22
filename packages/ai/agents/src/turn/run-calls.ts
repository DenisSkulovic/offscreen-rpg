// Running an admitted batch (AGT-14 to AGT-20, AGT-28, AGT-32): the calls run serially through the
// tool port, the submission last, and stop at the first stopping outcome.
import { heldBack, refuseEach, severalSubmissions } from './corrections.js';
import type { Effects } from './effects.js';
import type { TurnCode, TurnOutcome } from './outcome.js';
import type { ProposedCall, ToolOutcome, TurnPorts } from './ports.js';

export type Continuing = Extract<ToolOutcome, { kind: 'ok' | 'recoverable' }>;

/** The results to join the context with, or how the batch ended the turn. */
export type Ran =
  | readonly Continuing[]
  | Readonly<{
      code: TurnCode;
      accepted?: Partial<Pick<TurnOutcome, 'submitted'>>;
    }>;

type Run = Readonly<{
  ports: TurnPorts;
  effects: Effects;
  /** Why the turn stops before another call, if it does. */
  halted: () => TurnCode | undefined;
  submission: string | undefined;
}>;

/** One call through the port; a throw is an unknown effect (AGT-18). */
async function invoke(
  run: Run,
  call: ProposedCall,
  ordinal: number,
): Promise<ToolOutcome> {
  const effectKey = run.effects.key(ordinal);
  try {
    return await run.ports.invokeTool({
      ordinal,
      effectKey,
      toolName: call.toolName,
      toolCallId: call.toolCallId,
      input: call.input,
    });
  } catch {
    return { kind: 'unknown', recoveryRef: `recover:${effectKey}` };
  }
}

/** The batch as it runs: each call's result stands at its place in the proposal (AGT-29). */
type Batch = Readonly<{
  calls: readonly ProposedCall[];
  first: number;
  results: Continuing[];
}>;

/** AGT-29, AGT-80: a submission that does not run is listed, told and answered in words. */
function refuseSubmission(
  run: Run,
  { calls, first, results }: Batch,
  i: number,
  why: Readonly<{
    code: 'submission-not-run' | 'several-submissions';
    detail: string;
  }>,
): void {
  run.effects.skip(first + i, 1);
  const refused = calls.slice(i, i + 1);
  const refusal = { first: first + i, ...why };
  for (const result of refuseEach(run.ports, refused, refusal)) {
    results[i] = result;
  }
}

/** Runs one call into its place; returns how the turn ends, if it does. */
async function runOne(
  run: Run,
  { first, results }: Batch,
  i: number,
  call: ProposedCall,
): Promise<Exclude<Ran, readonly Continuing[]> | undefined> {
  const outcome = run.halted() ?? (await invoke(run, call, first + i));
  if (typeof outcome === 'string') {
    run.effects.skip(first + i, 1);
    return { code: outcome };
  }
  const stop = run.effects.settle(outcome, call.toolName, first + i);
  if (stop !== undefined) {
    return { code: stop };
  }
  if (outcome.kind !== 'ok' && outcome.kind !== 'recoverable') {
    return { code: 'effect-failed' };
  }
  if (outcome.kind === 'ok' && call.toolName === run.submission) {
    return { code: 'ok', accepted: { submitted: outcome.output } };
  }
  results[i] = outcome;
  return undefined;
}

/** The calls of the batch that did not succeed, each named in words. */
const failedCalls = ({ calls, results }: Batch): string[] =>
  calls.flatMap((call, i) => {
    const result = results[i];
    return result?.kind === 'recoverable'
      ? [`${call.toolName} (call ${String(i + 1)}: ${result.code})`]
      : [];
  });

/** AGT-14, AGT-29: the other calls in proposal order, then the one submission if they all gave `ok`. */
export async function runCalls(
  run: Run,
  calls: readonly ProposedCall[],
  first: number,
): Promise<Ran> {
  const batch: Batch = { calls, first, results: [] };
  const all = [...calls.entries()];
  const submissions = all.filter(([, c]) => c.toolName === run.submission);
  const order = all.filter(([, c]) => c.toolName !== run.submission);
  if (submissions.length === 1) {
    order.push(...submissions);
  } else {
    for (const [i] of submissions) {
      const detail = severalSubmissions(submissions.length);
      refuseSubmission(run, batch, i, { code: 'several-submissions', detail });
    }
  }
  for (const [done, [i, call]] of order.entries()) {
    const failed = call.toolName === run.submission ? failedCalls(batch) : [];
    if (failed.length > 0) {
      const detail = heldBack(failed);
      refuseSubmission(run, batch, i, { code: 'submission-not-run', detail });
      continue;
    }
    const ended = await runOne(run, batch, i, call);
    if (ended !== undefined) {
      for (const [later] of order.slice(done + 1)) {
        run.effects.skip(first + later, 1);
      }
      return ended;
    }
  }
  return batch.results;
}
