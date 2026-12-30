import { OPERATION_CONFLICT } from '../operations/operation.types.js';
import type { RootClaim } from './collection.types.js';

/** A repeated creation returns the stored root; another digest under its id conflicts. */
export function decideCreationReplay(
  existing: { readonly id: string; readonly digest: string | null },
  digest: string,
): RootClaim {
  return existing.digest === digest
    ? { kind: 'created', collectionId: existing.id, replayed: true }
    : OPERATION_CONFLICT;
}
