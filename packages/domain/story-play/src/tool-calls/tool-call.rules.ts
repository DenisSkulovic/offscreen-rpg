import type { InvocationResult } from '@offscreen/agents/composition';
import type { ToolOutcome } from '@offscreen/agents/turn';

/** What a stored result holds: only a success or a refusal the model sees is kept. */
export interface StoredOutcome {
  kind: 'ok' | 'recoverable';
  output: Extract<ToolOutcome, { kind: 'ok' }>['output'];
  code: string;
  detail?: string;
}

const notBuilt = (): never => {
  throw new Error('not built');
};

export const digestCall = (_tool: string, _input: unknown): string =>
  notBuilt();

export const parseStoredOutcome = (_text: string): StoredOutcome | undefined =>
  notBuilt();

export const decideRecordedAnswer = (
  _state: string,
  _kept: StoredOutcome | undefined,
): ToolOutcome => notBuilt();

export const describeResult = (
  _kind: 'read' | 'write',
  _result: Pick<InvocationResult, 'outcome' | 'disposition'>,
): { state: 'applied' | 'not_invoked'; outcome: ToolOutcome | undefined } =>
  notBuilt();

export const decideErasedAnswer = (
  _state: 'applied' | 'not_invoked',
): ToolOutcome => notBuilt();
