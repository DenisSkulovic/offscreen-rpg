import { toInvalidInput } from '../../operations/invalid-input.mapper.js';
import { prepareBody } from '../../texts/body.rules.js';
import type { PreparedBody } from '../../texts/body.rules.js';
import { batchSchema } from './changes.schema.js';
import type { BatchInput, ChangeInput } from './changes.schema.js';
import type { PreparedChange, PrepareResult } from './changes.types.js';
import { pathViolation } from './path.rules.js';

/** One change with its body hashed; a create whose body is refused has no prepared form. */
interface CheckedChange {
  readonly change: ChangeInput;
  readonly body: PreparedBody | undefined;
}

/** Capacity starting points, enforced before any effect; not product quotas. */
export const MAX_BATCH_CHANGES = 256;

/** DC-85: of all bodies together; not the limit of one (DC-84), since a batch holds many. */
export const MAX_BATCH_BYTES = 8 * 1024 * 1024;

/**
 * Pure validation outside the transaction: shape, path envelope, one change per
 * document, batch bounds, then body size/hash. Never truncates; refuses before effects.
 */
export function prepareBatch(
  input: unknown,
  options: { readonly allowEmpty?: boolean } = {},
): PrepareResult {
  const parsed = batchSchema.safeParse(input);
  if (!parsed.success) {
    return toInvalidInput(parsed.error);
  }
  const data = parsed.data;
  const issues = countIssues(data.changes.length, options.allowEmpty === true);
  const checked = checkChanges(data.changes, issues);
  if (totalBytes(checked) > MAX_BATCH_BYTES) {
    issues.push(`changes: bodies exceed ${String(MAX_BATCH_BYTES)} bytes`);
  }
  if (issues.length > 0) {
    return { kind: 'invalid_input', issues };
  }
  return { kind: 'ok', batch: toPreparedBatch(data, checked) };
}

/** Only a managed checkpoint may publish an intentionally empty edition. */
function countIssues(changes: number, allowEmpty: boolean): string[] {
  const issues: string[] = [];
  if (changes === 0 && !allowEmpty) {
    issues.push('changes: at least one change is required');
  }
  if (changes > MAX_BATCH_CHANGES) {
    issues.push(`changes: more than ${String(MAX_BATCH_CHANGES)}`);
  }
  return issues;
}

/** Adds each change's issues, in change order. */
function checkChanges(
  changes: readonly ChangeInput[],
  issues: string[],
): CheckedChange[] {
  const seen = new Set<string>();
  return changes.map((change, index) => {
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
    return { change, body: checkBody(change, at, issues) };
  });
}

function checkBody(
  change: ChangeInput,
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

function totalBytes(checked: readonly CheckedChange[]): number {
  return checked.reduce((sum, { body }) => sum + (body?.utf8Bytes ?? 0), 0);
}

function toPreparedBatch(data: BatchInput, checked: readonly CheckedChange[]) {
  return {
    collectionId: data.collectionId,
    operationId: data.operationId,
    ...(data.baseEdition === undefined
      ? {}
      : { baseEdition: data.baseEdition }),
    ...(data.title === undefined ? {} : { title: data.title }),
    changes: checked.flatMap(toPreparedChange),
    digestInput: {
      collectionId: data.collectionId,
      baseEdition: data.baseEdition ?? null,
      title: data.title ?? null,
      // Created document ids are random per attempt and excluded; order is kept.
      changes: checked.map(toDigestChange),
    },
  };
}

function toPreparedChange({ change, body }: CheckedChange): PreparedChange[] {
  switch (change.kind) {
    case 'create':
      return body === undefined
        ? []
        : [{ ...change, labels: change.labels ?? [], body }];
    case 'update':
      return [{ ...change, body }];
    case 'rename':
      // A rename is an update that changes only the path.
      return [{ ...change, kind: 'update' }];
    case 'remove':
    case 'restore':
      return [change];
  }
}

function toDigestChange({ change, body }: CheckedChange): unknown {
  return change.kind === 'create' || change.kind === 'update'
    ? { ...change, body: body?.sha256 }
    : change;
}
