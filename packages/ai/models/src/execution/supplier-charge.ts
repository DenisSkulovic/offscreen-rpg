// The supplier's charge for a possibly sent step (CONTRACT, Supplier evidence): known only from the supplier's own
// record of the effect, matching the step's identity and agreeing with what the stream reported.
import { readGenerationRecord } from './openrouter-generation.js';
import type { Transport } from './transport.js';
import { usdDecimalLexemesEqual } from './usd-decimal.js';

export type SupplierCharge =
  | {
      readonly state: 'known';
      /** The supplier's own decimal text, unchanged. */
      readonly amount: string;
      readonly tokens: { readonly input: number; readonly output: number };
    }
  | { readonly state: 'unresolved'; readonly reason: string };

export interface ChargeDependencies {
  readonly transport: Transport;
  readonly model: string;
  readonly providerId: string;
}

/** Provider-reported token counts of the stream; a count not reported is absent. */
interface StreamTokens {
  readonly input?: number;
  readonly output?: number;
}

/** The supplier's charge for a possibly sent step, from its record of the effect. */
export async function supplierCharge(
  deps: ChargeDependencies,
  step: {
    readonly exchange: {
      readonly effectId?: string;
      readonly conflict: boolean;
    };
    readonly tokens: StreamTokens;
    readonly streamCost: string | undefined;
    readonly deadlineAt: number;
    readonly signal: AbortSignal;
  },
): Promise<SupplierCharge> {
  const { effectId, conflict } = step.exchange;
  if (conflict) {
    return { state: 'unresolved', reason: 'identity-conflict' };
  }
  if (effectId === undefined) {
    return { state: 'unresolved', reason: 'missing-effect-id' };
  }
  const record = await readGenerationRecord(
    (id, signal) => deps.transport.readGeneration(id, signal),
    {
      generationId: effectId,
      modelId: deps.model,
      providerId: deps.providerId,
      deadlineAtMs: step.deadlineAt,
      signal: step.signal,
    },
  );
  if (record.kind !== 'ok') {
    return { state: 'unresolved', reason: record.reason };
  }
  const { prompt, completion } = record.tokens;
  if (
    (step.tokens.input !== undefined && step.tokens.input !== prompt) ||
    (step.tokens.output !== undefined && step.tokens.output !== completion) ||
    (step.streamCost !== undefined &&
      !usdDecimalLexemesEqual(step.streamCost, record.totalCostLexeme))
  ) {
    return { state: 'unresolved', reason: 'contradictory' };
  }
  return {
    state: 'known',
    amount: record.totalCostLexeme,
    tokens: { input: prompt, output: completion },
  };
}
