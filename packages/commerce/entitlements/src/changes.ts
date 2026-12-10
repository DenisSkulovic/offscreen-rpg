import { and, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '@offscreen/db';
import { FEATURES } from './catalog.js';
import { entitlementChange, entitlementFeature } from './db/tables.js';
import type { State } from './features.js';
import { bytes, denied, feature, userId, type Denied } from './inputs.js';

/* Operators' changes to one account's feature (ENT-6 to ENT-9, ENT-12, ENT-16). */

const setInput = z.strictObject({
  changeId: z.uuid(),
  userId,
  feature,
  held: z.boolean(),
  /** For a daily feature, the account's own limit; null returns it to the default. */
  limit: z.int().min(0).max(100_000).nullable(),
  /** The feature's current version, or null for a feature never changed. */
  expectedVersion: z.int().min(1).nullable(),
  operator: bytes(256),
  reason: bytes(1000),
});

/** `feature` is any name: one outside the catalog refuses with `invalid_input` (ENT-1). */
export type SetFeatureInput = Omit<z.input<typeof setInput>, 'feature'> & {
  readonly feature: string;
};

export type SetFeatureResult =
  | { readonly status: 'updated' | 'existing'; readonly version: number }
  | { readonly status: 'conflict' }
  | Denied<'version_mismatch' | 'invalid_input'>;

type Change = z.output<typeof setInput>;

/** ENT-7: whether a recorded change is this same change, repeated. */
const sameChange = (
  recorded: typeof entitlementChange.$inferSelect,
  change: Change,
  version: number,
): boolean =>
  recorded.userId === change.userId &&
  recorded.feature === change.feature &&
  recorded.version === version &&
  recorded.held === change.held &&
  recorded.dailyLimit === change.limit &&
  recorded.operatorId === change.operator &&
  recorded.reason === change.reason;

const featureKey = (change: Change) =>
  and(
    eq(entitlementFeature.userId, change.userId),
    eq(entitlementFeature.feature, change.feature),
  );

/**
 * ENT-6, ENT-16: moves the state from the named version to `version`. Returns the state it
 * replaced (none for a first change), or `mismatch` when the named version is not current;
 * the row lock makes concurrent changes of one version wait and then refuse.
 */
async function moveState(
  tx: Tx,
  change: Change,
  version: number,
): Promise<{ readonly previous: State | null } | 'mismatch'> {
  const next = { held: change.held, dailyLimit: change.limit, version };
  if (change.expectedVersion === null) {
    const inserted = await tx
      .insert(entitlementFeature)
      .values({ userId: change.userId, feature: change.feature, ...next })
      .onConflictDoNothing()
      .returning({ version: entitlementFeature.version });
    return inserted.length === 0 ? 'mismatch' : { previous: null };
  }
  const [current] = await tx
    .select()
    .from(entitlementFeature)
    .where(featureKey(change))
    .for('update');
  if (current?.version !== change.expectedVersion) {
    return 'mismatch';
  }
  await tx
    .update(entitlementFeature)
    .set({ ...next, updatedAt: sql`now()` })
    .where(featureKey(change));
  return { previous: current };
}

/**
 * ENT-12, ENT-13: adds the change record; records are never rewritten. A first change
 * records the default it replaced. Returns false when the change identity is already taken.
 */
async function recordChange(
  tx: Tx,
  change: Change,
  version: number,
  previous: State | null,
): Promise<boolean> {
  const fallback = FEATURES[change.feature];
  const inserted = await tx
    .insert(entitlementChange)
    .values({
      id: change.changeId,
      userId: change.userId,
      feature: change.feature,
      version,
      previousHeld: previous === null ? fallback.heldByDefault : previous.held,
      previousLimit:
        previous === null ? fallback.defaultLimit : previous.dailyLimit,
      held: change.held,
      dailyLimit: change.limit,
      operatorId: change.operator,
      reason: change.reason,
    })
    .onConflictDoNothing({ target: entitlementChange.id })
    .returning({ id: entitlementChange.id });
  return inserted.length === 1;
}

/** ENT-7: the answer for a change identity already recorded, if it is. */
async function answerRecorded(
  tx: Tx,
  change: Change,
  version: number,
): Promise<SetFeatureResult | undefined> {
  const [recorded] = await tx
    .select()
    .from(entitlementChange)
    .where(eq(entitlementChange.id, change.changeId));
  if (recorded === undefined) {
    return undefined;
  }
  return sameChange(recorded, change, version)
    ? { status: 'existing', version }
    : { status: 'conflict' };
}

/** Thrown inside the savepoint to undo the state move when the change identity is taken. */
class ChangeIdTaken extends Error {}

/**
 * Moves the state and records the change together, in a savepoint, so a change identity
 * taken by a concurrent call leaves no state moved without its record.
 */
async function apply(
  tx: Tx,
  change: Change,
  version: number,
): Promise<'updated' | 'mismatch' | 'taken'> {
  try {
    return await tx.transaction(async (sp) => {
      const moved = await moveState(sp, change, version);
      if (moved === 'mismatch') {
        return 'mismatch';
      }
      if (!(await recordChange(sp, change, version, moved.previous))) {
        throw new ChangeIdTaken();
      }
      return 'updated';
    });
  } catch (error) {
    if (error instanceof ChangeIdTaken) {
      return 'taken';
    }
    throw error;
  }
}

/** ENT-6 to ENT-9: records one operator's change to one account's feature. */
export async function setFeature(
  tx: Tx,
  input: SetFeatureInput,
): Promise<SetFeatureResult> {
  const parsed = setInput.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const change = parsed.data;
  if (FEATURES[change.feature].kind === 'boolean' && change.limit !== null) {
    return denied('invalid_input');
  }
  const version = (change.expectedVersion ?? 0) + 1;

  // 1. A change identity already recorded answers for itself (ENT-7).
  const earlier = await answerRecorded(tx, change, version);
  if (earlier !== undefined) {
    return earlier;
  }

  // 2. Move the state and record the change. When a concurrent call recorded this change
  //    identity meanwhile, the answer is that call's (ENT-7); otherwise a stale version
  //    changes nothing (ENT-6).
  const outcome = await apply(tx, change, version);
  if (outcome === 'updated') {
    return { status: 'updated', version };
  }
  return (
    (await answerRecorded(tx, change, version)) ??
    (outcome === 'taken' ? { status: 'conflict' } : denied('version_mismatch'))
  );
}
