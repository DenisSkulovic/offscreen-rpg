import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { prepareBody, type PreparedBody } from '../bodies/body.rules.js';
import { MAX_BODY_BYTES } from '../db/tables.js';
import { DOCUMENT_LIMITS } from '../schemas/limits.js';
import { pathViolation } from './path.js';

/** Capacity starting points (LIB E1 §3), enforced before any effect; not product quotas. */
export const MAX_BATCH_CHANGES = 256;
export const MAX_BATCH_BYTES = MAX_BODY_BYTES;

const text = (max: number) =>
  z.string().refine(
    (value) => {
      const length = Array.from(value).length;
      return length >= 1 && length <= max && !value.includes('\0');
    },
    `1..${String(max)} characters without NUL`,
  );
const title = text(DOCUMENT_LIMITS.titleCharacters);
const mediaType = text(255);
const labels = z.array(text(64)).max(32);
const path = z.string();

const create = z.strictObject({
  kind: z.literal('create'),
  path,
  title,
  mediaType,
  labels: labels.optional(),
  body: z.string(),
});
const update = z.strictObject({
  kind: z.literal('update'),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
  path: path.optional(),
  title: title.optional(),
  mediaType: mediaType.optional(),
  labels: labels.optional(),
  body: z.string().optional(),
});
const rename = z.strictObject({
  kind: z.literal('rename'),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
  path,
});
const remove = z.strictObject({
  kind: z.literal('remove'),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
});
const restore = z.strictObject({
  kind: z.literal('restore'),
  documentId: z.uuid(),
  path: path.optional(),
  fromVersionId: z.uuid().optional(),
});

const batchSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
  // Optional here, required at commit for every batch except one existing-document edit;
  // enforced after receipt replay (`commitEdit`).
  baseEdition: z.number().int().min(0).optional(),
  title: title.optional(),
  changes: z.array(
    z.discriminatedUnion('kind', [create, update, rename, remove, restore]),
  ),
});

export const editDocumentSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
  body: z.string(),
});

export type BatchInput = z.infer<typeof batchSchema>;

/** A change after validation: bodies hashed, ids allocated for creates. */
export type PreparedChange =
  | {
      kind: 'create';
      documentId: string;
      path: string;
      title: string;
      mediaType: string;
      labels: string[];
      body: PreparedBody;
    }
  | {
      kind: 'update';
      documentId: string;
      expectedVersionId: string;
      path?: string | undefined;
      title?: string | undefined;
      mediaType?: string | undefined;
      labels?: string[] | undefined;
      body?: PreparedBody | undefined;
    }
  | { kind: 'remove'; documentId: string; expectedVersionId: string }
  | {
      kind: 'restore';
      documentId: string;
      path?: string | undefined;
      fromVersionId?: string | undefined;
    };

export interface PreparedBatch {
  collectionId: string;
  operationId: string;
  baseEdition?: number;
  title?: string;
  changes: PreparedChange[];
  /** Canonical, body-free description of the batch for the digest. */
  digestInput: unknown;
}

export type PrepareResult =
  | { readonly kind: 'ok'; readonly batch: PreparedBatch }
  | { readonly kind: 'invalid-input'; readonly issues: readonly string[] };

/**
 * Pure validation outside the transaction: shape, path envelope, one change per
 * document, batch bounds, then body size/hash. Never truncates; refuses before effects.
 */
export function prepareBatch(
  input: unknown,
  options: { allowEmpty?: boolean } = {},
): PrepareResult {
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) {
    return {
      kind: 'invalid-input',
      issues: parsed.error.issues.map(
        (issue) => `${issue.path.join('.') || '(input)'}: ${issue.message}`,
      ),
    };
  }
  const data = parsed.data;
  const issues: string[] = [];
  // Only a managed checkpoint may publish an intentionally empty edition.
  if (data.changes.length === 0 && options.allowEmpty !== true) {
    issues.push('changes: at least one change is required');
  }
  if (data.changes.length > MAX_BATCH_CHANGES) {
    issues.push(`changes: more than ${String(MAX_BATCH_CHANGES)}`);
  }

  const seen = new Set<string>();
  let totalBytes = 0;
  const changes: PreparedChange[] = [];
  const digestChanges: unknown[] = [];

  data.changes.forEach((change, index) => {
    const at = `changes.${String(index)}`;
    if (change.kind !== 'create') {
      if (seen.has(change.documentId)) {
        issues.push(`${at}: second change to one document`);
      }
      seen.add(change.documentId);
    }
    if ('path' in change && change.path !== undefined) {
      const violation = pathViolation(change.path);
      if (violation !== undefined) {
        issues.push(`${at}.path: ${violation}`);
      }
    }
    const body = bodyOf(change, at, issues);
    if (body !== undefined) {
      totalBytes += body.utf8Bytes;
    }

    if (change.kind === 'create') {
      if (body === undefined) {
        return;
      }
      changes.push({
        kind: 'create',
        documentId: randomUUID(),
        path: change.path,
        title: change.title,
        mediaType: change.mediaType,
        labels: change.labels ?? [],
        body,
      });
      digestChanges.push({ ...change, body: body.sha256 });
    } else if (change.kind === 'update') {
      changes.push({
        kind: 'update',
        documentId: change.documentId,
        expectedVersionId: change.expectedVersionId,
        path: change.path,
        title: change.title,
        mediaType: change.mediaType,
        labels: change.labels,
        body,
      });
      digestChanges.push({ ...change, body: body?.sha256 });
    } else if (change.kind === 'rename') {
      // A rename is an update that changes only the path.
      changes.push({
        kind: 'update',
        documentId: change.documentId,
        expectedVersionId: change.expectedVersionId,
        path: change.path,
      });
      digestChanges.push(change);
    } else {
      changes.push(change);
      digestChanges.push(change);
    }
  });
  if (totalBytes > MAX_BATCH_BYTES) {
    issues.push(`changes: bodies exceed ${String(MAX_BATCH_BYTES)} bytes`);
  }
  if (issues.length > 0) {
    return { kind: 'invalid-input', issues };
  }

  return {
    kind: 'ok',
    batch: {
      collectionId: data.collectionId,
      operationId: data.operationId,
      ...(data.baseEdition === undefined
        ? {}
        : { baseEdition: data.baseEdition }),
      ...(data.title === undefined ? {} : { title: data.title }),
      changes,
      digestInput: {
        collectionId: data.collectionId,
        baseEdition: data.baseEdition ?? null,
        title: data.title ?? null,
        // Created document ids are random per attempt and excluded; order is kept.
        changes: digestChanges,
      },
    },
  };
}

function bodyOf(
  change: BatchInput['changes'][number],
  at: string,
  issues: string[],
): PreparedBody | undefined {
  if (!('body' in change) || change.body === undefined) {
    return undefined;
  }
  const checked = prepareBody(change.body);
  if (checked.kind === 'invalid') {
    issues.push(`${at}.body: ${checked.reason}`);
    return undefined;
  }
  return checked.body;
}
