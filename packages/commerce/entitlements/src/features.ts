import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Executor } from '@offscreen/db';
import { countOperations } from '@offscreen/usage';
import {
  FEATURE_NAMES,
  FEATURES,
  type Feature,
  type FeatureKind,
} from './catalog.js';
import { entitlementChange, entitlementFeature } from './db/tables.js';
import { denied, lookup, userId, type Denied } from './inputs.js';

/*
 * Whether an account holds a feature (ENT-2 to ENT-5, ENT-10). Every function runs on the
 * caller's executor and never catches a database error, so an unreadable state fails the
 * caller's transaction instead of answering from a default (ENT-14).
 */

export type FeatureCheck =
  { readonly status: 'held' } | Denied<'feature_not_held' | 'invalid_input'>;

export type QuotaCheck =
  | {
      readonly status: 'within';
      readonly limit: number;
      readonly count: number;
    }
  | (Denied<'quota_exhausted'> & {
      readonly limit: number;
      readonly count: number;
      readonly dayEndsAt: string;
    })
  | Denied<'feature_not_held' | 'invalid_input'>;

export interface FeatureView {
  readonly feature: Feature;
  readonly kind: FeatureKind;
  readonly held: boolean;
  readonly source: 'default' | 'operator';
  /** A daily feature's limit in effect; null for a boolean feature. */
  readonly limit: number | null;
  readonly version: number | null;
  readonly lastChange: {
    readonly operator: string;
    readonly reason: string;
    readonly at: string;
  } | null;
}

export type FeaturesRead =
  | { readonly status: 'features'; readonly features: readonly FeatureView[] }
  | Denied<'invalid_input'>;

export type State = typeof entitlementFeature.$inferSelect;

export async function stateOf(
  db: Executor,
  user: string,
  name: Feature,
): Promise<State | undefined> {
  const [row] = await db
    .select()
    .from(entitlementFeature)
    .where(
      and(
        eq(entitlementFeature.userId, user),
        eq(entitlementFeature.feature, name),
      ),
    );
  return row;
}

const heldIn = (name: Feature, state: State | undefined): boolean =>
  state?.held ?? FEATURES[name].heldByDefault;

const limitIn = (name: Feature, state: State | undefined): number | null =>
  FEATURES[name].kind === 'daily'
    ? (state?.dailyLimit ?? FEATURES[name].defaultLimit)
    : null;

/** ENT-2: whether the account holds the feature. */
export async function checkFeature(
  db: Executor,
  input: { readonly userId: string; readonly feature: string },
): Promise<FeatureCheck> {
  const parsed = lookup.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { userId: user, feature: name } = parsed.data;
  return heldIn(name, await stateOf(db, user, name))
    ? { status: 'held' }
    : denied('feature_not_held');
}

/**
 * ENT-3, ENT-4: whether the account may start one more step of a daily feature today. Run
 * it in the `financeTransaction` that opens the step's operation (ENT-5).
 */
export async function checkQuota(
  db: Executor,
  input: { readonly userId: string; readonly feature: string },
): Promise<QuotaCheck> {
  const parsed = lookup.safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const { userId: user, feature: name } = parsed.data;
  const definition = FEATURES[name];
  if (definition.kind !== 'daily') {
    return denied('invalid_input');
  }
  const state = await stateOf(db, user, name);
  if (!heldIn(name, state)) {
    return denied('feature_not_held');
  }
  const limit = state?.dailyLimit ?? definition.defaultLimit;
  const counted = await countOperations(db, { userId: user, mode: 'live' });
  if (counted.status !== 'counted') {
    throw new Error(`Usage refused the step count: ${counted.reason}`);
  }
  const { count, dayEndsAt } = counted;
  return count < limit
    ? { status: 'within', limit, count }
    : { status: 'denied', reason: 'quota_exhausted', limit, count, dayEndsAt };
}

/** ENT-10: every catalog feature of one account, with where its state comes from. */
export async function readFeatures(
  db: Executor,
  input: { readonly userId: string },
): Promise<FeaturesRead> {
  const parsed = z.strictObject({ userId }).safeParse(input);
  if (!parsed.success) {
    return denied('invalid_input');
  }
  const rows = await db
    .select({ state: entitlementFeature, change: entitlementChange })
    .from(entitlementFeature)
    .innerJoin(
      entitlementChange,
      and(
        eq(entitlementChange.userId, entitlementFeature.userId),
        eq(entitlementChange.feature, entitlementFeature.feature),
        eq(entitlementChange.version, entitlementFeature.version),
      ),
    )
    .where(eq(entitlementFeature.userId, parsed.data.userId));
  const byFeature = new Map(rows.map((row) => [row.state.feature, row]));
  return {
    status: 'features',
    features: FEATURE_NAMES.map((name): FeatureView => {
      const row = byFeature.get(name);
      return {
        feature: name,
        kind: FEATURES[name].kind,
        held: heldIn(name, row?.state),
        source: row === undefined ? 'default' : 'operator',
        limit: limitIn(name, row?.state),
        version: row?.state.version ?? null,
        lastChange:
          row === undefined
            ? null
            : {
                operator: row.change.operatorId,
                reason: row.change.reason,
                at: row.change.changedAt.toISOString(),
              },
      };
    }),
  };
}
