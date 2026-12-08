// What may be logged about one sent step: how its money settled and what the provider
// metadata lookup took.
import type { OpenRouterGenerationReceipt } from '@offscreen/models/execution';

export interface StepSettlement {
  readonly financialDisposition:
    'compatible' | 'held' | 'unresolved' | 'refused' | 'unacknowledged';
  readonly providerGenerationId?: string;
  readonly lookupAttempts?: number;
  readonly lookupElapsedMs?: number;
  readonly lookupReason?: string;
}

/** A fixed code word such as `unsettled_attempt`: no spaces, so never a sentence. */
export const codeWord = (value: unknown): string | undefined =>
  typeof value === 'string' && /^[a-z][a-z0-9_-]{0,63}$/i.test(value)
    ? value
    : undefined;

export function settlementReport(
  financialDisposition: StepSettlement['financialDisposition'],
  generationId: string | undefined,
  lookup: OpenRouterGenerationReceipt | undefined,
): StepSettlement {
  // The provider chose the id, so only an ordinary token is repeated.
  const named = /^[A-Za-z0-9_-]{1,128}$/.test(generationId ?? '');
  const trace = lookup?.diagnostic;
  const reason = codeWord(
    lookup?.kind === 'unresolved' ? lookup.reason : undefined,
  );
  return {
    financialDisposition,
    ...(named && { providerGenerationId: generationId! }),
    ...(trace?.lookupAttempts !== undefined && {
      lookupAttempts: Number(trace.lookupAttempts),
    }),
    ...(trace?.lookupElapsedMs !== undefined && {
      lookupElapsedMs: Number(trace.lookupElapsedMs),
    }),
    ...(reason !== undefined && { lookupReason: reason }),
  };
}
