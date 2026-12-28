// The tool message of one batch (AGT-15, AGT-96), and the note that stands for a large output (AGT-17). Workflow-safe: types only from `ai`.
import type { JSONValue, ToolModelMessage, ToolResultPart } from 'ai';
import type { ProposedCall, ToolOutcome } from '../ports/ports.types.js';
import type { ContextCaps, Rejection } from './context.types.js';
import { jsonCopy, rejectionOf } from './json-copy.rules.js';

/** An outcome that the turn goes on with. */
export type Continuing = Extract<ToolOutcome, { kind: 'ok' | 'recoverable' }>;

/** AGT-96: what to do about each refusal Agents itself gives. */
const WHAT_TO_DO: ReadonlyMap<string, string> = new Map([
  [
    'invalid-input',
    "The input does not fit the tool's schema; correct what the detail names and call again.",
  ],
  ['input-too-large', 'The input is too large; send less in one call.'],
  [
    'unknown-tool',
    'There is no such tool; call one of the tools you were given.',
  ],
  [
    'tool-not-offered',
    'None of these calls ran; call only the tools that the detail names.',
  ],
  [
    'call-id-repeated',
    'None of these calls ran; give every call an id of its own and send them again.',
  ],
  [
    'too-many-calls',
    'None of these calls ran; send fewer in one reply and the rest in a later one.',
  ],
  [
    'tool-limit',
    'None of these calls ran; make fewer calls and finish the work.',
  ],
  [
    'not-applied',
    'Nothing was changed; correct what the detail names and call again.',
  ],
  [
    'invalid-pattern',
    'Nothing was searched; give a shorter, valid regular expression.',
  ],
  [
    'file-not-found',
    'No file has that path; list the files and use one of theirs.',
  ],
  [
    'directory-not-found',
    'No directory has that path; list the files and use one of theirs.',
  ],
  [
    'file-exists',
    'A file already has that path; edit it, or choose another path.',
  ],
  ['is-directory', 'That path is a directory; name a file.'],
  ['not-directory', 'That path is a file; name a directory.'],
  [
    'directory-not-empty',
    'The directory still holds files; remove them first.',
  ],
  ['read-required', 'Read the file first, then repeat the change.'],
  [
    'stale-file',
    'The file changed since it was read; read it again, then repeat the change.',
  ],
  ['read-only', 'This cannot be changed; leave it as it is.'],
]);

/** AGT-17, AGT-184: what stands in place of an output that is too large. */
export function tooLargeNote({
  bytes,
  allowed,
  changed,
}: Readonly<{ bytes: number; allowed: number; changed: boolean }>): JSONValue {
  const sizes = `it is ${String(bytes)} bytes, and at most ${String(allowed)} can be shown`;
  return {
    code: 'result-too-large',
    detail: changed
      ? `The change was made, and only its result is not shown: ${sizes}. Do not repeat the call.`
      : `The result is not shown: ${sizes}. Ask for less in one call.`,
  };
}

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
