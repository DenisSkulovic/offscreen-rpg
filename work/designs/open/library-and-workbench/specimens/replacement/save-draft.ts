import { sql } from 'drizzle-orm';
import type { Database } from '../../../../../../packages/foundation/db/dist/src/database.js';
import type { TransactionPolicy } from '../../../../../../packages/foundation/db/dist/src/transaction/policy.js';
import { expectOneAffected } from '../../../../../../packages/foundation/db/dist/src/transaction/concurrency.js';

export const MAX_DRAFT_BODY_BYTES = 32_768;
export const MAX_WORKBENCH_EDITS = 32;
export const MAX_WORKBENCH_ACCEPTED_EDIT_BYTES = 1_048_576;

export type TrustedWorkbenchScope = Readonly<{
  ownerId: string;
  campaignId: string;
  operationId: string;
  workbenchId: string;
}>;

export type SaveDraftInput = Readonly<{
  requestId: string;
  documentId: string;
  expectedVersion: number;
  body: Buffer;
}>;

export type SaveDraftResult = Readonly<{
  documentId: string;
  resultingVersion: number;
}>;

export type SaveDraftRefusalCode =
  | 'invalid-input'
  | 'workbench-unavailable'
  | 'draft-unavailable'
  | 'version-conflict'
  | 'replay-conflict'
  | 'edit-limit'
  | 'byte-limit';

export class SaveDraftRefusal extends Error {
  readonly code: SaveDraftRefusalCode;

  constructor(code: SaveDraftRefusalCode, message: string) {
    super(message);
    this.name = 'SaveDraftRefusal';
    this.code = code;
  }
}

export function saveDraftTransactionPolicy(): TransactionPolicy {
  return {
    name: 'specimen.library-workbench.save-draft',
    workload: 'worker',
    isolation: 'read committed',
    readOnly: false,
    retry: 'none',
    timeoutMs: 10_000,
    statementTimeoutMs: 8_000,
    lockTimeoutMs: 2_000,
  };
}

function refuse(code: SaveDraftRefusalCode, message: string): never {
  throw new SaveDraftRefusal(code, message);
}

function assertBoundedInput(input: SaveDraftInput): void {
  if (
    !isUuid(input.requestId) ||
    !isUuid(input.documentId) ||
    !Number.isInteger(input.expectedVersion) ||
    input.expectedVersion <= 0
  ) {
    refuse('invalid-input', 'Save draft input fields are invalid or out of range.');
  }
  if (!Buffer.isBuffer(input.body) || input.body.length === 0) {
    refuse('invalid-input', 'Draft body must be non-empty bytes.');
  }
  if (input.body.length > MAX_DRAFT_BODY_BYTES) {
    refuse('invalid-input', 'Draft body exceeds the 32 KiB UTF-8 bound.');
  }
}

function isUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
    value,
  );
}

function bodiesEqual(left: Buffer, right: unknown): boolean {
  if (right instanceof Buffer) {
    return left.equals(right);
  }
  if (right instanceof Uint8Array) {
    return left.equals(Buffer.from(right));
  }
  return false;
}

type WorkbenchRow = Readonly<{
  status: string;
  edit_count: number;
  accepted_edit_bytes: number;
}>;

type ReceiptRow = Readonly<{
  document_id: string;
  expected_version: number;
  requested_body: Buffer;
  resulting_version: number;
}>;

type DraftRow = Readonly<{
  version: number;
}>;

export function saveDraft(
  database: Database,
  trustedScope: TrustedWorkbenchScope,
  input: SaveDraftInput,
): Promise<SaveDraftResult> {
  assertBoundedInput(input);

  return database.transaction(saveDraftTransactionPolicy(), async (tx) => {
    const workbench = await tx.execute<WorkbenchRow>(sql`
      SELECT status, edit_count, accepted_edit_bytes
      FROM specimen_lib_wb_replacement.workbench
      WHERE id = ${trustedScope.workbenchId}::uuid
        AND owner_id = ${trustedScope.ownerId}
        AND campaign_id = ${trustedScope.campaignId}::uuid
        AND operation_id = ${trustedScope.operationId}::uuid
      FOR UPDATE
    `);

    if (workbench.rows.length === 0) {
      refuse(
        'workbench-unavailable',
        'Workbench is absent or not owned by the trusted scope.',
      );
    }

    const wb = workbench.rows[0]!;
    if (wb.status !== 'open') {
      refuse('workbench-unavailable', 'Workbench is closed.');
    }

    const receipt = await tx.execute<ReceiptRow>(sql`
      SELECT document_id, expected_version, requested_body, resulting_version
      FROM specimen_lib_wb_replacement.edit_receipt
      WHERE workbench_id = ${trustedScope.workbenchId}::uuid
        AND request_id = ${input.requestId}::uuid
    `);

    if (receipt.rows.length === 1) {
      const existing = receipt.rows[0]!;
      const same =
        existing.document_id === input.documentId &&
        existing.expected_version === input.expectedVersion &&
        bodiesEqual(input.body, existing.requested_body);

      if (same) {
        return {
          documentId: input.documentId,
          resultingVersion: existing.resulting_version,
        };
      }

      refuse(
        'replay-conflict',
        'Existing receipt for this request id does not match the submitted fields.',
      );
    }

    const draft = await tx.execute<DraftRow>(sql`
      SELECT version
      FROM specimen_lib_wb_replacement.draft
      WHERE workbench_id = ${trustedScope.workbenchId}::uuid
        AND document_id = ${input.documentId}::uuid
    `);

    if (draft.rows.length === 0) {
      refuse(
        'draft-unavailable',
        'Draft for the authorized document does not exist on this workbench.',
      );
    }

    const current = draft.rows[0]!;
    if (current.version !== input.expectedVersion) {
      refuse('version-conflict', 'Draft version does not match expectedVersion.');
    }

    if (wb.edit_count >= MAX_WORKBENCH_EDITS) {
      refuse('edit-limit', 'Workbench edit count limit reached.');
    }

    const nextAccepted = wb.accepted_edit_bytes + input.body.length;
    if (nextAccepted > MAX_WORKBENCH_ACCEPTED_EDIT_BYTES) {
      refuse('byte-limit', 'Workbench accepted edit byte limit would be exceeded.');
    }

    const resultingVersion = input.expectedVersion + 1;

    const updated = await tx.execute(sql`
      UPDATE specimen_lib_wb_replacement.draft
      SET body = ${input.body}, version = ${resultingVersion}
      WHERE workbench_id = ${trustedScope.workbenchId}::uuid
        AND document_id = ${input.documentId}::uuid
        AND version = ${input.expectedVersion}
    `);
    expectOneAffected(updated.rowCount ?? 0);

    await tx.execute(sql`
      INSERT INTO specimen_lib_wb_replacement.edit_receipt (
        workbench_id,
        request_id,
        document_id,
        expected_version,
        requested_body,
        resulting_version
      ) VALUES (
        ${trustedScope.workbenchId}::uuid,
        ${input.requestId}::uuid,
        ${input.documentId}::uuid,
        ${input.expectedVersion},
        ${input.body},
        ${resultingVersion}
      )
    `);

    const counters = await tx.execute(sql`
      UPDATE specimen_lib_wb_replacement.workbench
      SET
        edit_count = edit_count + 1,
        accepted_edit_bytes = accepted_edit_bytes + ${input.body.length}
      WHERE id = ${trustedScope.workbenchId}::uuid
    `);
    expectOneAffected(counters.rowCount ?? 0);

    return {
      documentId: input.documentId,
      resultingVersion,
    };
  });
}