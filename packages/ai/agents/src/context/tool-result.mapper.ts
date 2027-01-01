// The tool message of one batch (AGT-15, AGT-96). Workflow-safe: types only from `ai`.
import type { ToolModelMessage, ToolResultPart } from 'ai';
import type { ProposedCall, ToolOutcome } from '../ports/ports.types.js';
import type { ContextCaps, Rejection } from './context.types.js';
import { jsonCopy, rejectionOf } from './json-copy.rules.js';
import { WHAT_TO_DO } from './result-wording.rules.js';

/** An outcome that the turn goes on with. */
export type Continuing = Extract<ToolOutcome, { kind: 'ok' | 'recoverable' }>;

function resultOutput(
  outcome: Continuing,
  caps: ContextCaps,
): ToolResultPart['output'] {
  if (outcome.kind === 'ok') {
    return { type: 'json', value: jsonCopy(outcome.output, caps) };
  }
  const message = WHAT_TO_DO.get(outcome.code);
  const value = {
    code: outcome.code,
    ...(outcome.detail !== undefined && { detail: outcome.detail }),
    ...(message !== undefined && { message }),
  };
  return { type: 'error-json', value };
}

/** The tool message of one batch, in proposal order (AGT-15). */
export function toolResultMessage(
  calls: readonly ProposedCall[],
  outcomes: readonly Continuing[],
  caps: ContextCaps,
): ToolModelMessage | Rejection {
  try {
    return {
      role: 'tool',
      content: calls.map((call, i): ToolResultPart => {
        const outcome = outcomes[i];
        if (outcome === undefined) {
          throw new TypeError(
            'tool result outcomes must match the proposed calls',
          );
        }
        return {
          type: 'tool-result',
          toolCallId: call.toolCallId,
          toolName: call.toolName,
          output: resultOutput(outcome, caps),
        };
      }),
    };
  } catch (error) {
    return rejectionOf(error);
  }
}
