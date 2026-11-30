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

function definitionStableKey(definition: UsageBudgetPolicyV1): string {
  return [
    definition.id,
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
    previous.scope === next.scope &&
    previous.metric === next.metric &&
    selectorKey(previous.selector) === selectorKey(next.selector) &&
    periodKey(previous.window) === periodKey(next.window)
  );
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

function validateStableDefinitionEvolution(input: {
  previous: BudgetScopeSnapshotV1 | null;
  next: BudgetScopeSnapshotV1;
}): Result<void> {
  if (input.previous === null) {
    return ok(undefined);
  }
  const previousById = new Map(
    input.previous.definitions.map((definition) => [
      definition.id,
      definition,
    ]),
  );
  const nextById = new Map(
    input.next.definitions.map((definition) => [definition.id, definition]),
  );

  for (const [id, previousDefinition] of previousById) {
    const nextDefinition = nextById.get(id);
    if (!nextDefinition) {
      return refused('invalid-history');
    }
    if (!definitionsCompatible(previousDefinition, nextDefinition)) {
      return refused('invalid-history');
    }
    if (previousDefinition.version === nextDefinition.version) {
      if (
        previousDefinition.limit !== nextDefinition.limit ||
        JSON.stringify(previousDefinition) !== JSON.stringify(nextDefinition)
      ) {
        return refused('invalid-history');
      }
      continue;
    }
    if (nextDefinition.version !== previousDefinition.version + 1) {
      return refused('invalid-history');
    }
  }

  const previousRetired = new Map(
    input.previous.retired.map((entry) => [entry.definition.id, entry]),
  );
  for (const entry of input.next.retired) {
    const existing = previousRetired.get(entry.definition.id);
    if (
      existing &&
      (existing.retiredAt !== entry.retiredAt ||
        JSON.stringify(existing.definition) !== JSON.stringify(entry.definition))
    ) {
      return refused('invalid-history');
    }
  }

  const previousKeys = new Set(
    input.previous.definitions.map((definition) => definitionStableKey(definition)),
  );
  for (const definition of input.next.definitions) {
    const key = definitionStableKey(definition);
    if (previousKeys.has(key) && !previousById.has(definition.id)) {
      return refused('invalid-history');
    }
  }

  return ok(undefined);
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
  const nextSnapshot = parsed.value;
  const retirementCheck = validateRetirementMarkers(nextSnapshot);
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
    nextSnapshot,
    previous: previousSnapshot,
  });
  if (revisionResult.kind !== 'ok') {
    return revisionResult;
  }

  const evolution = validateStableDefinitionEvolution({
    previous: previousSnapshot,
    next: nextSnapshot,
  });
  if (evolution.kind !== 'ok') {
    return evolution;
  }

  const historyResult = await request.verifyHistory(tx, {
    scope: request.scope,
    scopeKey: request.scopeKey,
    nextSnapshot,
    previousSnapshot,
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
