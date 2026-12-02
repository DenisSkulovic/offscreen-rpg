import { and, eq } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { expectOneAffected } from '@offscreen/db';
import {
  budgetScopeSnapshotV1Schema,
  usageBudgetPolicyV1Schema,
  type BudgetScopeKeyV1,
  type BudgetScopeSnapshotV1,
  type BudgetScopeV1,
  type UsageBudgetPolicyV1,
  type UsageBudgetRetirementV1,
} from '@offscreen/usage-policy/budget-policy';
import { normalizeFixedAnchorUtc } from '@offscreen/usage-policy/budget-policy';
import {
  usageBudgetScopeCurrent,
  usageBudgetScopeRevision,
} from './schema/authority.js';
import type { CustodyCode, Result } from './contracts.js';
import { sha256CanonicalJson } from './encoding.js';
import { readScopePointer } from './authority.js';

export type ScopePublicationHistoryRequest = Readonly<{
  scope: BudgetScopeV1;
  scopeKey: BudgetScopeKeyV1;
  nextSnapshot: BudgetScopeSnapshotV1;
  previousSnapshot: BudgetScopeSnapshotV1 | null;
  /** DB instant captured once under the lock; set by publication. */
  dbNowMs?: number;
}>;

export type ScopePublicationHistoryVerifier = (
  tx: Transaction,
  request: ScopePublicationHistoryRequest,
) => Promise<Result<void>>;

export type PublishScopeSnapshotRequest = Readonly<{
  scope: BudgetScopeV1;
  scopeKey: BudgetScopeKeyV1;
  expectedRevision: number | null;
  snapshot: unknown;
  operatorRole: string;
  verifyHistory: ScopePublicationHistoryVerifier;
}>;

export type PublishScopeSnapshotReceipt = Readonly<{
  scope: BudgetScopeV1;
  scopeKey: BudgetScopeKeyV1;
  revision: number;
  snapshotHash: string;
  publicationReceipt: Readonly<{
    schemaVersion: 1;
    scope: BudgetScopeV1;
    scopeKey: BudgetScopeKeyV1;
    revision: number;
    snapshotHash: string;
    operatorRole: string;
  }>;
  /** Newly committed canonical tombstones; present only when nonempty. */
  retired?: readonly UsageBudgetRetirementV1[];
}>;

function refused<T = never>(code: CustodyCode): Result<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}

function selectorKey(selector: UsageBudgetPolicyV1['selector']): string {
  if (selector === undefined) {
    return '';
  }
  return sha256CanonicalJson(selector);
}

function periodKey(window: UsageBudgetPolicyV1['window']): string {
  if (window.kind === 'fixed') {
    return `fixed:${normalizeFixedAnchorUtc(window.anchorUtc)}:${window.durationSeconds}`;
  }
  return `rolling:${window.durationSeconds}`;
}

/**
 * Semantic identity of a definition independent of ID, version and limit:
 * scope, metric (unit is implied by metric), normalized selector and
 * normalized period. Exported for the history verifier only; it is not the
 * accounting stable key.
 */
export function semanticDefinitionKey(definition: UsageBudgetPolicyV1): string {
  return [
    definition.scope,
    definition.metric,
    selectorKey(definition.selector),
    periodKey(definition.window),
  ].join('\u0000');
}

function definitionsCompatible(
  previous: UsageBudgetPolicyV1,
  next: UsageBudgetPolicyV1,
): boolean {
  return (
    previous.id === next.id &&
    semanticDefinitionKey(previous) === semanticDefinitionKey(next)
  );
}

function canonicalEqual(a: unknown, b: unknown): boolean {
  return sha256CanonicalJson(a) === sha256CanonicalJson(b);
}

function validateRevisionTransition(input: {
  scope: BudgetScopeV1;
  scopeKey: BudgetScopeKeyV1;
  expectedRevision: number | null;
  nextSnapshot: BudgetScopeSnapshotV1;
  previous: BudgetScopeSnapshotV1 | null;
}): Result<number> {
  if (input.nextSnapshot.scope !== input.scope) {
    return refused('invalid-history');
  }
  if (input.nextSnapshot.scopeKey !== input.scopeKey) {
    return refused('invalid-history');
  }
  if (input.previous === null) {
    if (input.expectedRevision !== null) {
      return refused('conflict');
    }
    if (input.nextSnapshot.revision !== 1) {
      return refused('invalid-history');
    }
    return ok(1);
  }
  if (input.expectedRevision !== input.previous.revision) {
    return refused('conflict');
  }
  const nextRevision = input.previous.revision + 1;
  if (input.nextSnapshot.revision !== nextRevision) {
    return refused('invalid-history');
  }
  return ok(nextRevision);
}

type EvolvedSnapshot = Readonly<{
  snapshot: BudgetScopeSnapshotV1;
  newlyRetired: readonly UsageBudgetRetirementV1[];
}>;

/**
 * Private evolution validation. Returns the normalized next snapshot (newly
 * retired markers stamped with the database instant, prior markers preserved
 * exactly) or a refusal. Pure; performs no writes.
 */
function evolveScopeSnapshot(input: {
  previous: BudgetScopeSnapshotV1 | null;
  next: BudgetScopeSnapshotV1;
  dbNow: Date;
}): Result<EvolvedSnapshot> {
  const { previous, next } = input;
  if (previous === null) {
    if (next.retired.length !== 0) {
      return refused('invalid-history');
    }
    return ok({ snapshot: next, newlyRetired: [] });
  }
  const previousById = new Map(previous.definitions.map((d) => [d.id, d]));
  const previousRetiredById = new Map(
    previous.retired.map((entry) => [entry.definition.id, entry]),
  );
  const nextById = new Map(next.definitions.map((d) => [d.id, d]));
  const nextRetiredById = new Map(
    next.retired.map((entry) => [entry.definition.id, entry]),
  );

  // Permanent tombstones: every prior marker survives exactly.
  for (const [id, prior] of previousRetiredById) {
    const carried = nextRetiredById.get(id);
    if (
      !carried ||
      nextById.has(id) ||
      carried.retiredAt !== prior.retiredAt ||
      !canonicalEqual(carried.definition, prior.definition)
    ) {
      return refused('invalid-history');
    }
  }

  // Active definitions: retained immutably, or retired by explicit marker.
  for (const [id, previousDefinition] of previousById) {
    const nextDefinition = nextById.get(id);
    if (nextDefinition) {
      if (nextRetiredById.has(id)) {
        return refused('invalid-history');
      }
      if (!definitionsCompatible(previousDefinition, nextDefinition)) {
        return refused('invalid-history');
      }
      if (previousDefinition.version === nextDefinition.version) {
        if (!canonicalEqual(previousDefinition, nextDefinition)) {
          return refused('invalid-history');
        }
        continue;
      }
      if (
        nextDefinition.version !== previousDefinition.version + 1 ||
        previousDefinition.limit === nextDefinition.limit ||
        !canonicalEqual(
          { ...previousDefinition, version: 0, limit: '' },
          { ...nextDefinition, version: 0, limit: '' },
        )
      ) {
        return refused('invalid-history');
      }
      continue;
    }
    // Removed: needs a new explicit tombstone with the exact prior definition.
    const marker = nextRetiredById.get(id);
    if (
      !marker ||
      previousRetiredById.has(id) ||
      !canonicalEqual(marker.definition, previousDefinition)
    ) {
      return refused('invalid-history');
    }
    // E1 conservatively forbids every new platform retirement at this seam.
    if (previous.scope === 'platform') {
      return refused('invalid-history');
    }
  }

  // No tombstone without a previous active definition.
  const stampedAt = input.dbNow.toISOString();
  const newlyRetired: UsageBudgetRetirementV1[] = [];
  const normalizedRetired: UsageBudgetRetirementV1[] = [];
  for (const entry of next.retired) {
    const prior = previousRetiredById.get(entry.definition.id);
    if (prior) {
      normalizedRetired.push(prior);
      continue;
    }
    if (!previousById.has(entry.definition.id)) {
      return refused('invalid-history');
    }
    const stamped: UsageBudgetRetirementV1 = {
      definition: entry.definition,
      retiredAt: stampedAt,
    };
    newlyRetired.push(stamped);
    normalizedRetired.push(stamped);
  }

  // New active IDs: never a retired ID, never an immediate alias of a
  // definition retired in this same revision.
  const newlyRetiredKeys = new Set(
    newlyRetired.map((entry) => semanticDefinitionKey(entry.definition)),
  );
  for (const definition of next.definitions) {
    if (previousById.has(definition.id)) {
      continue;
    }
    if (
      previousRetiredById.has(definition.id) ||
      newlyRetiredKeys.has(semanticDefinitionKey(definition))
    ) {
      return refused('invalid-history');
    }
  }

  return ok({
    snapshot: { ...next, retired: normalizedRetired },
    newlyRetired,
  });
}

function validateRetirementMarkers(
  next: BudgetScopeSnapshotV1,
): Result<void> {
  const activeIds = new Set(next.definitions.map((definition) => definition.id));
  for (const entry of next.retired) {
    if (activeIds.has(entry.definition.id)) {
      return refused('invalid-history');
    }
    try {
      usageBudgetPolicyV1Schema.parse(entry.definition);
    } catch {
      return refused('invalid-history');
    }
  }
  return ok(undefined);
}

export function parseScopeSnapshotInput(
  scope: BudgetScopeV1,
  scopeKey: BudgetScopeKeyV1,
  snapshot: unknown,
): Result<BudgetScopeSnapshotV1> {
  let parsed: BudgetScopeSnapshotV1;
  try {
    parsed = budgetScopeSnapshotV1Schema.parse(snapshot);
  } catch {
    return refused('invalid-history');
  }
  if (parsed.scope !== scope || parsed.scopeKey !== scopeKey) {
    return refused('invalid-history');
  }
  return ok(parsed);
}

export function computeScopeSnapshotHash(snapshot: BudgetScopeSnapshotV1): string {
  return sha256CanonicalJson(snapshot);
}

export async function publishScopeSnapshot(
  tx: Transaction,
  request: PublishScopeSnapshotRequest,
  dbNow: Date,
): Promise<Result<PublishScopeSnapshotReceipt>> {
  const parsed = parseScopeSnapshotInput(
    request.scope,
    request.scopeKey,
    request.snapshot,
  );
  if (parsed.kind !== 'ok') {
    return parsed;
  }
  const proposedSnapshot = parsed.value;
  const retirementCheck = validateRetirementMarkers(proposedSnapshot);
  if (retirementCheck.kind !== 'ok') {
    return retirementCheck;
  }

  const pointer = await readScopePointer(
    tx,
    request.scope,
    request.scopeKey,
    { forUpdate: true },
  );
  if (pointer.kind !== 'ok') {
    return pointer;
  }

  const previousSnapshot =
    pointer.value.kind === 'present' ? pointer.value.snapshot : null;

  const revisionResult = validateRevisionTransition({
    scope: request.scope,
    scopeKey: request.scopeKey,
    expectedRevision: request.expectedRevision,
    nextSnapshot: proposedSnapshot,
    previous: previousSnapshot,
  });
  if (revisionResult.kind !== 'ok') {
    return revisionResult;
  }

  const evolution = evolveScopeSnapshot({
    previous: previousSnapshot,
    next: proposedSnapshot,
    dbNow,
  });
  if (evolution.kind !== 'ok') {
    return evolution;
  }
  const nextSnapshot = evolution.value.snapshot;
  const newlyRetired = evolution.value.newlyRetired;

  const historyResult = await request.verifyHistory(tx, {
    scope: request.scope,
    scopeKey: request.scopeKey,
    nextSnapshot,
    previousSnapshot,
    dbNowMs: dbNow.getTime(),
  });
  if (historyResult.kind !== 'ok') {
    return historyResult;
  }

  const snapshotHash = computeScopeSnapshotHash(nextSnapshot);
  const publicationReceipt = Object.freeze({
    schemaVersion: 1 as const,
    scope: request.scope,
    scopeKey: request.scopeKey,
    revision: revisionResult.value,
    snapshotHash,
    operatorRole: request.operatorRole,
  });
  const publicationReceiptHash = sha256CanonicalJson(publicationReceipt);

  const inserted = await tx
    .insert(usageBudgetScopeRevision)
    .values({
      scope: request.scope,
      scopeKey: request.scopeKey,
      revision: revisionResult.value,
      snapshot: nextSnapshot,
      snapshotHash,
      effectiveAt: dbNow,
      operatorRole: request.operatorRole,
      publicationReceipt: {
        ...publicationReceipt,
        requestHash: publicationReceiptHash,
      },
    })
    .returning({ revision: usageBudgetScopeRevision.revision });
  expectOneAffected(inserted.length);

  if (pointer.value.kind === 'missing') {
    const created = await tx
      .insert(usageBudgetScopeCurrent)
      .values({
        scope: request.scope,
        scopeKey: request.scopeKey,
        revision: revisionResult.value,
      })
      .returning({ revision: usageBudgetScopeCurrent.revision });
    expectOneAffected(created.length);
  } else {
    const updated = await tx
      .update(usageBudgetScopeCurrent)
      .set({ revision: revisionResult.value })
      .where(
        and(
          eq(usageBudgetScopeCurrent.scope, request.scope),
          eq(usageBudgetScopeCurrent.scopeKey, request.scopeKey),
          eq(usageBudgetScopeCurrent.revision, request.expectedRevision as number),
        ),
      )
      .returning({ revision: usageBudgetScopeCurrent.revision });
    expectOneAffected(updated.length);
  }

  return ok({
    scope: request.scope,
    scopeKey: request.scopeKey,
    revision: revisionResult.value,
    snapshotHash,
    publicationReceipt,
    ...(newlyRetired.length > 0 ? { retired: newlyRetired } : {}),
  });
}

export function isExplicitEmptySnapshot(
  reading: Awaited<ReturnType<typeof readScopePointer>>,
): boolean {
  if (reading.kind !== 'ok') {
    return false;
  }
  if (reading.value.kind === 'missing') {
    return false;
  }
  return (
    reading.value.snapshot.definitions.length === 0 &&
    reading.value.snapshot.retired.length === 0
  );
}

export type { UsageBudgetRetirementV1 };
