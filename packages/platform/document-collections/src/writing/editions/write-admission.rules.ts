import {
  FORBIDDEN,
  OPERATION_CONFLICT,
  RETIRED,
} from '../../operations/operation.types.js';
import type {
  GrantRole,
  LockedRoot,
  Receipt,
} from '../../operations/operation.types.js';
import type { PreparedBatch } from './changes.types.js';
import type { EditAccess, EditResult } from './edit.types.js';

/** A receipt answers a replay: the stored outcome, or a conflict for another meaning. */
export function decideReplay(
  receipt: Receipt,
  digest: string,
): { readonly edition: number } | { readonly result: EditResult } {
  if (receipt.digest !== digest) {
    return { result: OPERATION_CONFLICT };
  }
  if (receipt.resultKind === 'no-op') {
    return { result: { kind: 'no_op', replayed: true } };
  }
  if (
    receipt.resultKind !== 'edition-created' ||
    receipt.resultEdition === null
  ) {
    return { result: OPERATION_CONFLICT };
  }
  return { edition: receipt.resultEdition };
}

/** A managed write needs the exact managed root and scope. */
export function isManagedRootOf(root: LockedRoot, scopeId: string): boolean {
  return root.mode === 'managed' && root.managerScopeId === scopeId;
}

/** Why a write that is not a replay is refused, if it is. */
export function refuseFreshWrite(
  member: {
    readonly root: LockedRoot;
    readonly role: GrantRole | undefined;
    readonly access: EditAccess;
  },
  batch: PreparedBatch,
): EditResult | undefined {
  // Only an owner or editor of an active collection writes.
  if (member.access.kind === 'ordinary') {
    if (member.role === 'reader') {
      return FORBIDDEN;
    }
    if (member.root.retiredAt !== null) {
      return RETIRED;
    }
  }
  // Only a single existing-document edit may omit the base. Checked after the
  // receipt, so a baseless batch committed before this rule still replays.
  if (batch.baseEdition === undefined && !isSingleDocumentEdit(batch)) {
    return {
      kind: 'invalid_input',
      issues: [
        'baseEdition: required unless the batch edits one existing document',
      ],
    };
  }
  return undefined;
}

/**
 * One update, rename or remove of an existing document and no edition title: the only batch
 * whose expected version is its whole precondition. A create, a restore or a title has no
 * version to compare, so it names the base edition.
 */
function isSingleDocumentEdit(batch: PreparedBatch): boolean {
  const [change, ...rest] = batch.changes;
  return (
    rest.length === 0 &&
    batch.title === undefined &&
    (change?.kind === 'update' || change?.kind === 'remove')
  );
}
