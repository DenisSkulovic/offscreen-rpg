// Running an admitted batch (AGT-14 to AGT-20, AGT-28, AGT-32): the calls run serially through the
// tool port and stop at the first stopping outcome.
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

export async function runCalls(
  run: Run,
  calls: readonly ProposedCall[],
  first: number,
): Promise<Ran> {
  const { effects } = run;
  const results: Continuing[] = [];
  for (const [i, call] of calls.entries()) {
    const outcome = run.halted() ?? (await invoke(run, call, first + i));
    if (typeof outcome === 'string') {
      effects.skip(first + i, calls.length - i);
      return { code: outcome };
    }
    const stop = effects.settle(outcome, call.toolName, first + i);
    if (stop !== undefined) {
      effects.skip(first + i + 1, calls.length - i - 1);
      return { code: stop };
    }
    if (outcome.kind !== 'ok' && outcome.kind !== 'recoverable') {
      return { code: 'effect-failed' };
    }
    if (outcome.kind === 'ok' && call.toolName === run.submission) {
      return { code: 'ok', accepted: { submitted: outcome.output } };
    }
    results.push(outcome);
  }
  return results;
}
