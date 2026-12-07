import type {
  InvocationContext,
  InvocationResult,
  LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import type { Fence } from '../attempts/fence.js';
import { recordRefusedMutation } from '../effects/effects.js';

export interface FileWriteHost {
  readonly db: Db;
  readonly storyId: string;
  readonly fence: Fence;
}

const DETAIL_CHARS = 200;

/** Mastra's own text for a call that wrote nothing, bounded, as a refusal the model can act on. */
function noChange(result: InvocationResult): InvocationResult {
  const { outcome } = result;
  if (outcome.kind !== 'ok') {
    return result;
  }
  const said =
    typeof outcome.output === 'string'
      ? outcome.output
      : JSON.stringify(outcome.output);
  return {
    ...result,
    outcome: {
      kind: 'recoverable',
      code: 'no-change',
      detail: said.slice(0, DETAIL_CHARS),
    },
  };
}

/** The receiptless status of a call known to have applied nothing; undefined records none. */
function unappliedStatus({
  outcome,
  disposition,
}: InvocationResult): 'recoverable' | 'failed' | undefined {
  if (disposition.kind !== 'known-no-effect') {
    return undefined;
  }
  // Mastra answers an unmatched edit as text, with nothing written.
  if (outcome.kind === 'ok' || outcome.kind === 'recoverable') {
    return 'recoverable';
  }
  if (outcome.kind === 'cancelled') {
    return 'recoverable';
  }
  return outcome.kind === 'failed' ? 'failed' : undefined;
}

/**
 * Records a `write_file`, `edit_file` or `delete` call that applied nothing, and answers it as
 * a refusal even when Mastra reported text. Its provider reads are preparation and write no
 * row; an applied mutation records its own effect and receipt, and an unknown outcome records
 * nothing.
 */
export function recordedFileWrite(
  binding: LocalToolBinding,
  host: FileWriteHost,
): LocalToolBinding {
  const record = async (
    result: InvocationResult,
    context: InvocationContext,
  ): Promise<InvocationResult> => {
    const { custody } = result;
    const status = unappliedStatus(result);
    // A call refused before the tool ran touched nothing and records nothing.
    if (
      status === undefined ||
      custody === undefined ||
      custody.effectiveInput === null
    ) {
      return result;
    }
    try {
      const alreadyApplied = await recordRefusedMutation(
        host,
        {
          effectKey: context.effectKey,
          intentSha256: custody.intentSha256,
          toolName: binding.name,
          toolVersion: custody.toolVersion,
          observe: () => undefined,
        },
        status,
      );
      return alreadyApplied ? result : noChange(result);
    } catch (error) {
      const lost = error instanceof AuthorityDenied;
      return {
        ...result,
        outcome: lost
          ? { kind: 'denied', code: 'authority-denied', effect: 'none' }
          : { kind: 'failed', code: 'operation-error', effect: 'none' },
      };
    }
  };

  return Object.freeze({
    ...binding,
    invoke: async (input: unknown, context: InvocationContext) =>
      record(await binding.invoke(input, context), context),
    invokeText: async (text: string, context: InvocationContext) =>
      record(await binding.invokeText(text, context), context),
  });
}
