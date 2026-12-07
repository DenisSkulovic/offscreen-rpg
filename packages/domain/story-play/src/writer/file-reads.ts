import { z } from 'zod';
import {
  settleInvocation,
  type InvocationContext,
  type InvocationResult,
  type LocalToolBinding,
} from '@offscreen/agents/composition';
import type { Db } from '@offscreen/document-collections';
import type { Fence } from '../attempts/fence.js';
import type { Disclosure } from '../effects/effects.js';
import { recordUnserved, settleRead } from '../effects/settle-read.js';
import type { ReadObservationTracker } from '../working/read-observations.js';
import { refusing } from '../working/tools.js';

export interface FileReadHost {
  readonly db: Db;
  readonly storyId: string;
  readonly fence: Fence;
  readonly tracker: Pick<ReadObservationTracker, 'record'>;
  /** The running calls' disclosures by effect key; the per-call providers add to them. */
  readonly buffers: Map<string, Disclosure[]>;
}

/** The tools whose provider calls are settled here, once, instead of one by one. */
export const SETTLED_FILE_READS = ['read_file', 'list_files'] as const;

/**
 * Settles one `read_file` or `list_files` call over its projected output before it is
 * delivered. Only a delivered `read_file` body of a working document lets the writer edit it.
 */
export function settledFileRead(
  binding: LocalToolBinding,
  host: FileReadHost,
  maxOutputBytes: number,
): LocalToolBinding {
  const bodies = binding.name === 'read_file';

  const settle = async (
    result: InvocationResult,
    context: InvocationContext,
    disclosures: readonly Disclosure[],
  ): Promise<InvocationResult> => {
    const { outcome, custody } = result;
    // A call refused before the tool ran touched nothing and records nothing.
    if (custody === undefined || custody.effectiveInput === null) {
      return result;
    }
    if (outcome.kind === 'unknown') {
      return result;
    }
    const effect = {
      db: host.db,
      storyId: host.storyId,
      fence: host.fence,
      signal: context.signal,
      invocation: {
        effectKey: context.effectKey,
        intentSha256: custody.intentSha256,
        toolName: binding.name,
        toolVersion: custody.toolVersion,
        observe: () => undefined,
      },
    };
    const served = bodies ? disclosures.map((d) => d.observation) : [];
    const settled = await settleInvocation({
      isWrite: false,
      signal: context.signal,
      effectKey: context.effectKey,
      run: () =>
        refusing(async () => {
          if (outcome.kind !== 'ok') {
            return recordUnserved(
              effect,
              outcome.kind === 'cancelled' ? 'recoverable' : outcome.kind,
            );
          }
          await settleRead(
            effect,
            { schema: z.string(), maxBytes: maxOutputBytes },
            {
              output: outcome.output,
              served,
              sources: disclosures.flatMap((d) =>
                d.source === undefined ? [] : [d.source],
              ),
            },
            outcome.output,
          );
        }),
      project: () => ({ ok: true, output: null }),
    });
    // The settlement's own refusal replaces the tool's outcome; nothing is delivered with it.
    if (settled.outcome.kind !== 'ok') {
      return { ...result, outcome: settled.outcome };
    }
    if (outcome.kind === 'ok') {
      for (const o of served) {
        if (o.scope.startsWith('working:')) {
          host.tracker.record(o);
        }
      }
    }
    return result;
  };

  const run = async (
    context: InvocationContext,
    call: () => Promise<InvocationResult>,
  ): Promise<InvocationResult> => {
    const disclosures: Disclosure[] = [];
    host.buffers.set(context.effectKey, disclosures);
    try {
      return await settle(await call(), context, disclosures);
    } finally {
      host.buffers.delete(context.effectKey);
    }
  };

  return Object.freeze({
    ...binding,
    invoke: (input: unknown, context: InvocationContext) =>
      run(context, () => binding.invoke(input, context)),
    invokeText: (text: string, context: InvocationContext) =>
      run(context, () => binding.invokeText(text, context)),
  });
}
