import { and, eq, sql } from 'drizzle-orm';
import { expectOneAffected, type Database, type Transaction } from '@offscreen/db';
import {
  storytellerFunding,
  storytellerRun,
} from '@offscreen/story-persistence/storyteller';
import type { ProviderObservation, Result, TrustedAuthority } from './contracts.js';
import {
  approvalIdentityFromHash,
  buildGrantApprovalTuple,
  computeGrantApprovalHash,
  readScopePointerVector,
  resolveCurrentAuthority,
  type GrantBindingRecord,
  verifyIssuedGrantApproval,
} from './authority.js';
import { inferenceGrantBinding } from './schema/authority.js';
import { inferenceOperation } from './schema/operations.js';
import {
  createRecoveryPort,
  type ClaimedLookupRequest,
} from './recovery.js';
import { createScopePublicationHistoryVerifier } from './history.js';
import {
  publishScopeSnapshot,
  type PublishScopeSnapshotReceipt,
  type PublishScopeSnapshotRequest,
} from './scope-policies.js';
import { createCustodyStore } from './storage.js';
import type { FinishAttemptOutcome } from './settlement.js';

function freezeTrustedAuthority(authority: TrustedAuthority): TrustedAuthority {
  return Object.freeze({
    ...authority,
    target: Object.freeze({ ...authority.target }),
    route: Object.freeze({ ...authority.route }),
    fixtureActivation:
      authority.fixtureActivation === null
        ? null
        : Object.freeze({ ...authority.fixtureActivation }),
    verifyAdmission: authority.verifyAdmission,
    verifyTerminal: authority.verifyTerminal,
    verifyLegacyFact: authority.verifyLegacyFact,
  });
}

function refused<T = never>(code: import('./contracts.js').CustodyCode): Result<T> {
  return { kind: 'refused', code };
}

function ok<T>(value: T): Result<T> {
  return { kind: 'ok', value };
}

export type BindGrantRequest = Readonly<{
  operationId: string;
  grantId: string;
  ownerId: string;
  accountId: string;
  runId: string;
  purpose: string;
  recipeId: 'direct.v1' | 'read-then-result.v1';
  storyId: string | null;
  routeId: string;
}>;

export type OperatorPublishScopeSnapshotRequest = Readonly<{
  scope: PublishScopeSnapshotRequest['scope'];
  scopeKey: PublishScopeSnapshotRequest['scopeKey'];
  expectedRevision: number | null;
  snapshot: unknown;
}>;

async function readDbNow(tx: Transaction): Promise<Date | null> {
  const result = await tx.execute(sql`SELECT clock_timestamp() AS now`);
  const rows = Array.isArray(result.rows) ? result.rows : [];
  const row = rows[0];
  if (typeof row !== 'object' || row === null || !('now' in row)) {
    return null;
  }
  const raw = row.now;
  const instant =
    raw instanceof Date
      ? raw
      : typeof raw === 'string' || typeof raw === 'number'
        ? new Date(raw)
        : null;
  if (instant === null || Number.isNaN(instant.getTime())) {
    return null;
  }
  const ms = instant.getTime();
  return Number.isSafeInteger(ms) ? new Date(ms) : null;
}

function bindingFromRow(
  row: typeof inferenceGrantBinding.$inferSelect,
): GrantBindingRecord {
  return {
    operationId: row.operationId,
    grantId: row.grantId,
    grantRevision: row.grantRevision,
    ownerId: row.ownerId,
    accountId: row.accountId,
    runId: row.runId,
    purpose: row.purpose,
    routeId: row.routeId,
    recipeId: row.recipeId,
    storyId: row.storyId ?? null,
    expiresAt: row.expiresAt,
    approvalIdentity: row.approvalIdentity,
    approvalHash: row.approvalHash,
  };
}

function bindingsEqual(a: GrantBindingRecord, b: GrantBindingRecord): boolean {
  return (
    a.operationId === b.operationId &&
    a.grantId === b.grantId &&
    a.grantRevision === b.grantRevision &&
    a.ownerId === b.ownerId &&
    a.accountId === b.accountId &&
    a.runId === b.runId &&
    a.purpose === b.purpose &&
    a.routeId === b.routeId &&
    a.recipeId === b.recipeId &&
    a.storyId === b.storyId &&
    a.expiresAt.getTime() === b.expiresAt.getTime() &&
    a.approvalIdentity === b.approvalIdentity &&
    a.approvalHash === b.approvalHash
  );
}

export async function bindGrantInTransaction(
  tx: Transaction,
  request: BindGrantRequest,
  authority: TrustedAuthority,
): Promise<Result<GrantBindingRecord>> {
  if (request.storyId !== null) {
    return refused('invalid-binding');
  }
  if (!/^[a-z0-9][a-z0-9._:-]{0,99}$/.test(request.purpose)) {
    return refused('invalid-binding');
  }
  if (request.routeId !== authority.route.routeId) {
    return refused('not-authorized');
  }
  if (!(request.recipeId in authority.route.recipeEnvelopes)) {
    return refused('invalid-binding');
  }

  const dbNow = await readDbNow(tx);
  if (dbNow === null) {
    return refused('db-unavailable');
  }

  // Same current-authority path as admission: registered platform route,
  // grant availability, and exact owner/payer/run relationship.
  const authorityResult = await resolveCurrentAuthority(tx, {
    grantId: request.grantId,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    route: authority.route,
    dbNow,
  });
  if (authorityResult.kind !== 'ok') {
    return authorityResult;
  }
  const grant = authorityResult.value.grant;

  const [account] = await tx
    .select({ id: storytellerFunding.id, stopped: storytellerFunding.stopped })
    .from(storytellerFunding)
    .where(eq(storytellerFunding.id, request.accountId))
    .limit(1);
  if (!account || account.stopped) {
    return refused('stopped');
  }
  const [run] = await tx
    .select({ id: storytellerRun.id, enabled: storytellerRun.enabled })
    .from(storytellerRun)
    .where(
      and(
        eq(storytellerRun.id, request.runId),
        eq(storytellerRun.accountId, request.accountId),
      ),
    )
    .limit(1);
  if (!run || !run.enabled) {
    return refused('stopped');
  }

  // Required platform and account scope snapshots must be published and valid.
  const scopeVector = await readScopePointerVector(
    tx,
    request.accountId,
    request.storyId,
  );
  if (scopeVector.kind !== 'ok') {
    return scopeVector;
  }

  if (grant.noExpiry || grant.expiresAt === null) {
    return refused('not-authorized');
  }
  if (grant.requestedRoute !== request.routeId) {
    return refused('not-authorized');
  }

  const expiresAt = new Date(grant.expiresAt);
  if (expiresAt.getTime() <= dbNow.getTime()) {
    return refused('deadline');
  }

  const tuple = buildGrantApprovalTuple({
    binding: {
      operationId: request.operationId,
      grantId: request.grantId,
      grantRevision: grant.revision,
      ownerId: request.ownerId,
      accountId: request.accountId,
      runId: request.runId,
      purpose: request.purpose,
      routeId: request.routeId,
      recipeId: request.recipeId,
      storyId: null,
      expiresAt,
      approvalHash: '',
      approvalIdentity: '',
    },
    grant,
    route: authority.route,
  });
  const approvalHash = computeGrantApprovalHash(tuple);
  const approvalIdentity = approvalIdentityFromHash(approvalHash);
  const binding: GrantBindingRecord = {
    operationId: request.operationId,
    grantId: request.grantId,
    grantRevision: grant.revision,
    ownerId: request.ownerId,
    accountId: request.accountId,
    runId: request.runId,
    purpose: request.purpose,
    routeId: request.routeId,
    recipeId: request.recipeId,
    storyId: null,
    expiresAt,
    approvalHash,
    approvalIdentity,
  };

  const verified = verifyIssuedGrantApproval({
    grant,
    binding,
    route: authority.route,
    target: authority.target,
    now: dbNow,
  });
  if (verified.kind !== 'ok') {
    return verified;
  }

  const [operationRow] = await tx
    .select({ id: inferenceOperation.id })
    .from(inferenceOperation)
    .where(eq(inferenceOperation.id, request.operationId))
    .limit(1);
  if (operationRow) {
    return refused('conflict');
  }

  const [byOperation] = await tx
    .select()
    .from(inferenceGrantBinding)
    .where(eq(inferenceGrantBinding.operationId, request.operationId))
    .limit(1);
  const [byGrant] = await tx
    .select()
    .from(inferenceGrantBinding)
    .where(eq(inferenceGrantBinding.grantId, request.grantId))
    .limit(1);

  if (byOperation && byGrant && byOperation.operationId !== byGrant.operationId) {
    return refused('conflict');
  }

  const existingRow = byOperation ?? byGrant;
  if (existingRow) {
    const existing = bindingFromRow(existingRow);
    if (bindingsEqual(existing, binding)) {
      return ok(existing);
    }
    return refused('conflict');
  }

  const inserted = await tx
    .insert(inferenceGrantBinding)
    .values({
      operationId: binding.operationId,
      grantId: binding.grantId,
      grantRevision: binding.grantRevision,
      ownerId: binding.ownerId,
      accountId: binding.accountId,
      runId: binding.runId,
      purpose: binding.purpose,
      routeId: binding.routeId,
      recipeId: binding.recipeId,
      storyId: binding.storyId,
      expiresAt: binding.expiresAt,
      approvalIdentity: binding.approvalIdentity,
      approvalHash: binding.approvalHash,
    })
    .returning();
  expectOneAffected(inserted.length);
  const row = inserted[0];
  if (!row) {
    return refused('invalid-state');
  }
  return ok(bindingFromRow(row));
}

export function createUsageCustodyOperator(
  database: Pick<Database, 'transaction'>,
  authority: TrustedAuthority,
  lookupClaimed: (input: ClaimedLookupRequest) => Promise<ProviderObservation>,
) {
  const frozenAuthority = freezeTrustedAuthority(authority);
  if (frozenAuthority.role !== 'operator') {
    throw new Error('usage-custody operator factory requires operator role');
  }

  const verifyHistory = createScopePublicationHistoryVerifier(
    frozenAuthority.verifyLegacyFact,
  );
  const store = createCustodyStore(database, frozenAuthority);
  const recovery = createRecoveryPort(store);

  return Object.freeze({
    inspectOperation: recovery.inspectOperation.bind(recovery),
    publishScopeSnapshot: async (
      request: OperatorPublishScopeSnapshotRequest,
    ): Promise<Result<PublishScopeSnapshotReceipt>> => {
      const locked = await store.runLocked(
        'publishScopeSnapshot',
        'admission',
        async (tx) => {
          const dbNow = await readDbNow(tx);
          if (dbNow === null) {
            return refused('db-unavailable');
          }
          return publishScopeSnapshot(
            tx,
            {
              scope: request.scope,
              scopeKey: request.scopeKey,
              expectedRevision: request.expectedRevision,
              snapshot: request.snapshot,
              operatorRole: frozenAuthority.target.operatorRole,
              verifyHistory,
            },
            dbNow,
          );
        },
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },
    bindGrant: async (
      request: BindGrantRequest,
    ): Promise<Result<GrantBindingRecord>> => {
      const locked = await store.runLocked('bindGrant', 'admission', (tx) =>
        bindGrantInTransaction(tx, request, frozenAuthority),
      );
      if (locked.kind !== 'ok') {
        return locked;
      }
      return locked.value;
    },
    closeAbandonedOperation: recovery.closeAbandonedOperation.bind(recovery),
    reconcileClaimedAttempt: async (
      operationId: string,
      attemptId: string,
    ): Promise<Result<FinishAttemptOutcome>> =>
      recovery.reconcileClaimedAttempt(operationId, attemptId, lookupClaimed),
  });
}
