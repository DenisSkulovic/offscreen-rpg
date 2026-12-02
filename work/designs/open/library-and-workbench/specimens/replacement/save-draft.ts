import { sql } from 'drizzle-orm';
import {
  DatabaseTransactionError,
  expectOneAffected,
  type Database,
  type TransactionPolicy,
} from '../../../../../../packages/foundation/db/dist/src/index.js';

export const MAX_DRAFT_BODY_BYTES = 32_768;
export const MAX_WORKBENCH_EDITS = 32;
export const MAX_WORKBENCH_ACCEPTED_EDIT_BYTES = 1_048_576;
const MAX_EXPECTED_VERSION = 2_147_483_646;

const UTF8_DECODER = new TextDecoder('utf-8', { fatal: true });
const CANONICAL_UUID_V4 =
  /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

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

function isCanonicalUuidV4(value: string): boolean {
  return CANONICAL_UUID_V4.test(value);
}

function requireOwnerId(ownerId: string): string {
  if (typeof ownerId !== 'string' || ownerId.length === 0) {
    refuse('invalid-input', 'Trusted ownerId must be a non-empty string.');
  }
  return ownerId;
}

function requireUuidField(value: string, label: string): string {
  if (!isCanonicalUuidV4(value)) {
    refuse('invalid-input', `${label} must be a canonical lowercase UUIDv4.`);
  }
  return value;
}

function requireExpectedVersion(value: number): number {
  if (!Number.isInteger(value) || value <= 0 || value > MAX_EXPECTED_VERSION) {
    refuse('invalid-input', 'expectedVersion must be a positive integer within bounds.');
  }
  return value;
}

function requireBody(body: Buffer): Buffer {
  if (!Buffer.isBuffer(body) || body.length === 0) {
    refuse('invalid-input', 'Draft body must be non-empty bytes.');
  }
  if (body.length > MAX_DRAFT_BODY_BYTES) {
    refuse('invalid-input', 'Draft body exceeds the 32 KiB UTF-8 bound.');
  }
  const owned = Buffer.allocUnsafe(body.length);
  body.copy(owned);
  try {
    UTF8_DECODER.decode(owned);
  } catch {
    refuse('invalid-input', 'Draft body must be valid UTF-8.');
  }
  return owned;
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

function unwrapApplicationRefusal(error: unknown): never {
  if (
    error instanceof DatabaseTransactionError &&
    error.category === 'application' &&
    error.cause instanceof SaveDraftRefusal
  ) {
    throw error.cause;
  }
  throw error;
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

export async function saveDraft(
  database: Database,
  trustedScope: TrustedWorkbenchScope,
  input: SaveDraftInput,
): Promise<SaveDraftResult> {
  const scope = {
    ownerId: requireOwnerId(trustedScope.ownerId),
    campaignId: requireUuidField(trustedScope.campaignId, 'campaignId'),
    operationId: requireUuidField(trustedScope.operationId, 'operationId'),
    workbenchId: requireUuidField(trustedScope.workbenchId, 'workbenchId'),
  };
  const requestId = requireUuidField(input.requestId, 'requestId');
  const documentId = requireUuidField(input.documentId, 'documentId');
  const expectedVersion = requireExpectedVersion(input.expectedVersion);
  const body = requireBody(input.body);
  const bodyByteLength = body.length;

  try {
    return await database.transaction(saveDraftTransactionPolicy(), async (tx) => {
      const workbench = await tx.execute<WorkbenchRow>(sql`
        SELECT status, edit_count, accepted_edit_bytes
        FROM specimen_lib_wb_replacement.workbench
        WHERE id = ${scope.workbenchId}::uuid
          AND owner_id = ${scope.ownerId}
          AND campaign_id = ${scope.campaignId}::uuid
          AND operation_id = ${scope.operationId}::uuid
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
        WHERE workbench_id = ${scope.workbenchId}::uuid
          AND request_id = ${requestId}::uuid
      `);

      if (receipt.rows.length === 1) {
        const existing = receipt.rows[0]!;
        const same =
          existing.document_id === documentId &&
          existing.expected_version === expectedVersion &&
          bodiesEqual(body, existing.requested_body);

        if (same) {
          return {
            documentId,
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
        WHERE workbench_id = ${scope.workbenchId}::uuid
          AND document_id = ${documentId}::uuid
      `);

      if (draft.rows.length === 0) {
        refuse(
          'draft-unavailable',
          'Draft for the authorized document does not exist on this workbench.',
        );
      }

      const current = draft.rows[0]!;
      if (current.version !== expectedVersion) {
        refuse('version-conflict', 'Draft version does not match expectedVersion.');
      }

      if (wb.edit_count >= MAX_WORKBENCH_EDITS) {
        refuse('edit-limit', 'Workbench edit count limit reached.');
      }

      const nextAccepted = wb.accepted_edit_bytes + bodyByteLength;
      if (nextAccepted > MAX_WORKBENCH_ACCEPTED_EDIT_BYTES) {
        refuse('byte-limit', 'Workbench accepted edit byte limit would be exceeded.');
      }

      const resultingVersion = expectedVersion + 1;

      const updated = await tx.execute(sql`
        UPDATE specimen_lib_wb_replacement.draft
        SET body = ${body}, version = ${resultingVersion}
        WHERE workbench_id = ${scope.workbenchId}::uuid
          AND document_id = ${documentId}::uuid
          AND version = ${expectedVersion}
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
          ${scope.workbenchId}::uuid,
          ${requestId}::uuid,
          ${documentId}::uuid,
          ${expectedVersion},
          ${body},
          ${resultingVersion}
        )
      `);

      const counters = await tx.execute(sql`
        UPDATE specimen_lib_wb_replacement.workbench
        SET
          edit_count = edit_count + 1,
          accepted_edit_bytes = accepted_edit_bytes + ${bodyByteLength}
        WHERE id = ${scope.workbenchId}::uuid
      `);
      expectOneAffected(counters.rowCount ?? 0);

      return {
        documentId,
        resultingVersion,
      };
    });
  } catch (error) {
    unwrapApplicationRefusal(error);
  }
}