import { and, eq } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import {
  budgetScopeSnapshotV1Schema,
  type BudgetScopeSnapshotV1,
} from '@offscreen/usage-policy/budget-policy';
import {
  usageBudgetScopeCurrent,
  usageBudgetScopeRevision,
} from '../schema/authority.js';
import type { Result } from '../contracts.js';
import { sha256CanonicalJson } from '../encoding.js';
import { ok, refused } from '../result.js';

export type ScopePointerReading =
  | Readonly<{ kind: 'missing' }>
  | Readonly<{
      kind: 'present';
      revision: number;
      snapshot: BudgetScopeSnapshotV1;
      snapshotHash: string;
    }>;

export type ScopePointerVector = Readonly<{
  platform: ScopePointerReading;
  account: ScopePointerReading;
  story: ScopePointerReading | null;
  snapshots: readonly BudgetScopeSnapshotV1[];
  vectorHash: string;
}>;

function parseSnapshot(
  scope: BudgetScopeSnapshotV1['scope'],
  scopeKey: BudgetScopeSnapshotV1['scopeKey'],
  revision: number,
  snapshot: unknown,
  snapshotHash: string,
): Result<BudgetScopeSnapshotV1> {
  let parsed: BudgetScopeSnapshotV1;
  try {
    parsed = budgetScopeSnapshotV1Schema.parse(snapshot);
  } catch {
    return refused('invalid-history');
  }
  if (
    parsed.scope !== scope ||
    parsed.scopeKey !== scopeKey ||
    parsed.revision !== revision
  ) {
    return refused('authority-drift');
  }
  const recomputed = sha256CanonicalJson(parsed);
  if (recomputed !== snapshotHash) {
    return refused('authority-drift');
  }
  return ok(parsed);
}

export async function readScopePointer(
  tx: Transaction,
  scope: BudgetScopeSnapshotV1['scope'],
  scopeKey: BudgetScopeSnapshotV1['scopeKey'],
  lock?: Readonly<{ forUpdate: true }>,
): Promise<Result<ScopePointerReading>> {
  const pointerQuery = tx
    .select()
    .from(usageBudgetScopeCurrent)
    .where(
      and(
        eq(usageBudgetScopeCurrent.scope, scope),
        eq(usageBudgetScopeCurrent.scopeKey, scopeKey),
      ),
    )
    .limit(1);
  const [pointer] = lock?.forUpdate
    ? await pointerQuery.for('update')
    : await pointerQuery;
  if (!pointer) {
    return ok({ kind: 'missing' });
  }
  const [revisionRow] = await tx
    .select()
    .from(usageBudgetScopeRevision)
    .where(
      and(
        eq(usageBudgetScopeRevision.scope, scope),
        eq(usageBudgetScopeRevision.scopeKey, scopeKey),
        eq(usageBudgetScopeRevision.revision, pointer.revision),
      ),
    )
    .limit(1);
  if (!revisionRow) {
    return refused('authority-drift');
  }
  const parsed = parseSnapshot(
    scope,
    scopeKey,
    pointer.revision,
    revisionRow.snapshot,
    revisionRow.snapshotHash,
  );
  if (parsed.kind !== 'ok') {
    return parsed;
  }
  return ok({
    kind: 'present',
    revision: pointer.revision,
    snapshot: parsed.value,
    snapshotHash: revisionRow.snapshotHash,
  });
}

export function assembleScopePointerVector(input: {
  accountId: string;
  storyId: string | null;
  platform: ScopePointerReading;
  account: ScopePointerReading;
  story: ScopePointerReading | null;
}): Result<ScopePointerVector> {
  if (input.platform.kind === 'missing' || input.account.kind === 'missing') {
    return refused('invalid-history');
  }
  if (input.storyId !== null) {
    if (!input.story || input.story.kind === 'missing') {
      return refused('invalid-history');
    }
  }
  const snapshots: BudgetScopeSnapshotV1[] = [
    input.platform.snapshot,
    input.account.snapshot,
  ];
  if (input.storyId !== null && input.story?.kind === 'present') {
    snapshots.push(input.story.snapshot);
  }
  const vectorHash = sha256CanonicalJson(
    snapshots.map((snapshot) => ({
      scope: snapshot.scope,
      scopeKey: snapshot.scopeKey,
      revision: snapshot.revision,
      snapshotHash: sha256CanonicalJson(snapshot),
    })),
  );
  return ok({
    platform: input.platform,
    account: input.account,
    story: input.story,
    snapshots,
    vectorHash,
  });
}

export async function readScopePointerVector(
  tx: Transaction,
  accountId: string,
  storyId: string | null,
): Promise<Result<ScopePointerVector>> {
  const platform = await readScopePointer(tx, 'platform', 'platform');
  if (platform.kind !== 'ok') {
    return platform;
  }
  const account = await readScopePointer(tx, 'account', accountId);
  if (account.kind !== 'ok') {
    return account;
  }
  const story =
    storyId === null
      ? null
      : await readScopePointer(tx, 'story', storyId);
  if (story !== null && story.kind !== 'ok') {
    return story;
  }
  if (story !== null && story.value.kind === 'missing') {
    return refused('invalid-history');
  }
  return assembleScopePointerVector({
    accountId,
    storyId,
    platform: platform.value,
    account: account.value,
    story: story?.value ?? null,
  });
}