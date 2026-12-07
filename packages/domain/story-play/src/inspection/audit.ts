import type { Tx } from '@offscreen/document-collections';
import { storyDiagnosticAccess } from '../db/tables.js';

/** The audit row could not be written: the caller must not disclose. */
export class AuditUnavailable extends Error {
  readonly code = 'audit_unavailable';
  constructor(cause: unknown) {
    super('audit unavailable', { cause });
    this.name = 'AuditUnavailable';
  }
}

/** Safe metadata only (DWB §4.1): ids and codes, never bodies, file names or secrets. */
export interface DiagnosticAccess {
  readonly actorUserId: string;
  readonly storyId: string;
  readonly attemptId?: string;
  /** Identifier or digest of what was read. */
  readonly object?: string;
  readonly action: string;
  readonly purpose: string;
  readonly outcome: string;
  readonly requestCorrelation: string;
}

/**
 * Appends one audit row; the caller commits it before disclosing. A denial is
 * recorded in a transaction that is not rolled back by the refusal.
 */
export async function recordAccess(
  tx: Tx,
  row: DiagnosticAccess,
): Promise<void> {
  try {
    await tx.insert(storyDiagnosticAccess).values(row);
  } catch (error) {
    throw new AuditUnavailable(error);
  }
}
