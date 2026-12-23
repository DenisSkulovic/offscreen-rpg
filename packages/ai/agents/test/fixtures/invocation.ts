// The invocation context and the effect reports a spec's operation makes.
import type { ObserveEffect } from '../../src/tools/invocation.types.js';

export const ctx = (
  signal = new AbortController().signal,
  effectKey = 'turn-1:e0',
) => ({ effectKey, signal });

export const applied = (observe: ObserveEffect): void => {
  observe({ kind: 'known-applied', receiptRef: 'receipt-1' });
};
export const none = (observe: ObserveEffect): void => {
  observe({ kind: 'known-no-effect' });
};
