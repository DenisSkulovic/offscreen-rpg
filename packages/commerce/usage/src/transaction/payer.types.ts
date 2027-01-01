import type { Tx } from '@offscreen/db';

/**
 * Who pays for what a finance transaction does (USG-301). `listOperations` is read again each time
 * the transaction begins. A change that moves nobody's money names `nobody`.
 */
export type NamedPayer =
  | { readonly userId: string }
  | { readonly operationId: string }
  | { readonly attemptId: string }
  | { readonly listOperations: (tx: Tx) => Promise<readonly string[]> }
  | 'nobody';
