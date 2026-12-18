import type { Actor } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db, Tx } from '@offscreen/db';
import { storyDiagnosticAccess } from '../db/tables/index.js';
import type { InspectionConfig } from './config.js';
import { requireInspector } from './designation.js';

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

/** The one refusal of a dev read: denied, foreign and missing are indistinguishable. */
export const NOT_FOUND = { kind: 'not-found' } as const;

export interface InspectionRead {
  readonly storyId: string;
  readonly attemptId?: string | undefined;
  /** A safe id of the object read (never a path, title, cursor or body). */
  readonly object?: string | undefined;
  readonly action: string;
  readonly requestCorrelation: string;
}

/**
 * Every dev read: authority, the read and its audit row in one transaction, which commits
 * before anything is returned. An audit failure rejects with `AuditUnavailable`, which the
 * host conceals as not found. A denial is audited in its own transaction, so the refusal
 * does not roll it back; its audit failure still answers not found.
 */
export async function inspectedRead<T extends { readonly kind: string }>(
  db: Db,
  cfg: InspectionConfig,
  actor: Actor,
  request: InspectionRead,
  read: (tx: Tx) => Promise<T>,
): Promise<T | typeof NOT_FOUND> {
  const row = {
    actorUserId: actor.userId,
    storyId: request.storyId,
    ...(request.attemptId !== undefined && { attemptId: request.attemptId }),
    ...(request.object !== undefined && { object: request.object }),
    action: request.action,
    requestCorrelation: request.requestCorrelation,
  };
  try {
    return await db.transaction(
      async (tx) => {
        const { purpose } = await requireInspector(
          tx,
          cfg,
          actor,
          request.storyId,
        );
        const result = await read(tx);
        await recordAccess(tx, { ...row, purpose, outcome: result.kind });
        return result;
      },
      { isolationLevel: 'repeatable read' },
    );
  } catch (error) {
    if (!(error instanceof AuthorityDenied)) {
      throw error;
    }
    await db
      .transaction((tx) =>
        recordAccess(tx, {
          ...row,
          purpose: 'development-inspection',
          outcome: 'denied',
        }),
      )
      .catch(() => undefined);
    return NOT_FOUND;
  }
}
