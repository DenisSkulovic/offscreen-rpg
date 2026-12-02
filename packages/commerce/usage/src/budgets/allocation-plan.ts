import { z } from 'zod';
import {
  budgetScopeSnapshotV1Schema,
  usageClassificationV1Schema,
  usageCapabilityV1Schema,
  type BudgetScopeSnapshotV1,
  type BudgetSelectorV1,
  type BudgetScopeV1,
  type BudgetScopeKeyV1,
  type UsageClassificationV1,
  type UsageMetricNameV1,
  type UsageMetricUnitV1,
} from './budget-types.js';
import {
  effectiveUsagePolicySchema,
  policyIdSchema,
  type EffectiveUsagePolicy,
  type UsageWindowDefinition,
} from '@offscreen/entitlements/policy';
import { normalizeFixedAnchorUtc } from './window-semantics.js';

const usageMetricUnitsByName: Record<UsageMetricNameV1, UsageMetricUnitV1> = {
  requests: 'count',
  input_tokens: 'token',
  generated_tokens: 'token',
  microusd: 'microusd',
  background_jobs: 'job',
};

const decimalStringSchema = z.string().regex(/^\d+$/);

export const metricVectorV1Schema = z
  .strictObject({
    requests: decimalStringSchema,
    input_tokens: decimalStringSchema,
    generated_tokens: decimalStringSchema,
    microusd: decimalStringSchema,
    background_jobs: decimalStringSchema,
  })
  .superRefine((vector, context) => {
    if (vector.requests !== '1' && vector.requests !== '2') {
      context.addIssue({ code: 'custom', path: ['requests'], message: 'invalid' });
    }
    if (vector.background_jobs !== '0') {
      context.addIssue({
        code: 'custom',
        path: ['background_jobs'],
        message: 'invalid',
      });
    }
  });

export type MetricVectorV1 = z.infer<typeof metricVectorV1Schema>;

export const usageBudgetRegistryEntryV1Schema = z.strictObject({
  capability: usageCapabilityV1Schema,
  route: policyIdSchema,
  model: z.string().min(1).max(160),
  provider: z.string().min(1).max(100),
  purpose: policyIdSchema,
});

export type UsageBudgetRegistryEntryV1 = z.infer<
  typeof usageBudgetRegistryEntryV1Schema
>;
export type UsageBudgetRegistryV1 = readonly UsageBudgetRegistryEntryV1[];

const grantReferenceSchema = z.strictObject({
  id: policyIdSchema,
  revision: z.number().int().positive().max(1_000_000),
});

export type UsageAllocationPlanDenialCode =
  | 'invalid-budget-authority'
  | 'incompatible-budget'
  | 'unsupported-metric'
  | 'invalid-envelope'
  | 'budget-plan-limit';

export type UsageAllocationPlanEntryV1 = {
  readonly scope: BudgetScopeV1;
  readonly scopeKey: BudgetScopeKeyV1;
  readonly budgetId: string;
  readonly definitionRevision: number;
  readonly metric: UsageMetricNameV1;
  readonly metricVersion: 1;
  readonly unit: UsageMetricUnitV1;
  readonly window: UsageWindowDefinition['window'];
  readonly selector?: BudgetSelectorV1;
  readonly limit: string;
  readonly reservedQuantity: string;
  readonly sources: readonly string[];
};

export type UsageAllocationPlanV1 = {
  readonly schemaVersion: 1;
  readonly classification: UsageClassificationV1;
  readonly policy: EffectiveUsagePolicy;
  readonly grant: z.infer<typeof grantReferenceSchema>;
  readonly envelope: MetricVectorV1;
  readonly scopeSnapshots: readonly BudgetScopeSnapshotV1[];
  readonly entries: readonly UsageAllocationPlanEntryV1[];
};

export type UsageAllocationPlanResult =
  | { kind: 'allowed'; plan: UsageAllocationPlanV1 }
  | { kind: 'denied'; code: UsageAllocationPlanDenialCode };

function compareUtf16(left: string, right: string): number {
  const limit = Math.min(left.length, right.length);
  for (let index = 0; index < limit; index += 1) {
    const delta = left.charCodeAt(index) - right.charCodeAt(index);
    if (delta !== 0) {
      return delta;
    }
  }
  return left.length - right.length;
}

function sortSources(values: readonly string[]): string[] {
  return [...values].sort(compareUtf16);
}

function sortOwnKeys(keys: readonly string[]): string[] {
  return [...keys].sort(compareUtf16);
}

function isPlanResult(value: unknown): value is UsageAllocationPlanResult {
  if (typeof value !== 'object' || value === null || !('kind' in value)) {
    return false;
  }
  const kind = value.kind;
  return kind === 'allowed' || kind === 'denied';
}

function deny(code: UsageAllocationPlanDenialCode): UsageAllocationPlanResult {
  return { kind: 'denied', code };
}

function parseOrDeny<T>(
  schema: z.ZodType<T>,
  value: unknown,
  code: UsageAllocationPlanDenialCode,
): T | UsageAllocationPlanResult {
  const parsed = schema.safeParse(value);
  if (!parsed.success) {
    return deny(code);
  }
  return parsed.data;
}

export function projectMetric(
  vector: MetricVectorV1,
  metric: UsageMetricNameV1,
): bigint {
  if (!(metric in vector)) {
    throw new Error('unsupported_metric');
  }
  return BigInt(vector[metric]);
}

function registryHasTuple(
  registry: UsageBudgetRegistryV1,
  classification: UsageClassificationV1,
): boolean {
  return registry.some(
    (entry) =>
      entry.capability === classification.capability &&
      entry.route === classification.route &&
      entry.model === classification.model &&
      entry.provider === classification.provider &&
      entry.purpose === classification.purpose,
  );
}

function selectorValueRegistered(
  registry: UsageBudgetRegistryV1,
  field: keyof BudgetSelectorV1,
  value: string,
): boolean {
  if (field === 'capability') {
    return registry.some((entry) => entry.capability === value);
  }
  if (field === 'route') {
    return registry.some((entry) => entry.route === value);
  }
  if (field === 'model') {
    return registry.some((entry) => entry.model === value);
  }
  if (field === 'provider') {
    return registry.some((entry) => entry.provider === value);
  }
  return registry.some((entry) => entry.purpose === value);
}

function validateSelectorRegistered(
  registry: UsageBudgetRegistryV1,
  selector: BudgetSelectorV1 | undefined,
): boolean {
  if (!selector) {
    return true;
  }
  for (const [field, value] of Object.entries(selector) as Array<
    [keyof BudgetSelectorV1, string]
  >) {
    if (!selectorValueRegistered(registry, field, value)) {
      return false;
    }
  }
  return true;
}

function selectorMatches(
  selector: BudgetSelectorV1 | undefined,
  classification: UsageClassificationV1,
): boolean {
  if (!selector) {
    return true;
  }
  if (
    selector.capability !== undefined &&
    selector.capability !== classification.capability
  ) {
    return false;
  }
  if (selector.route !== undefined && selector.route !== classification.route) {
    return false;
  }
  if (selector.model !== undefined && selector.model !== classification.model) {
    return false;
  }
  if (
    selector.provider !== undefined &&
    selector.provider !== classification.provider
  ) {
    return false;
  }
  if (
    selector.purpose !== undefined &&
    selector.purpose !== classification.purpose
  ) {
    return false;
  }
  return true;
}

function scopeKeyForDefinition(
  scope: BudgetScopeV1,
  classification: UsageClassificationV1,
): BudgetScopeKeyV1 | UsageAllocationPlanResult {
  if (scope === 'platform') {
    return 'platform';
  }
  if (scope === 'account') {
    return classification.accountId;
  }
  if (classification.storyId === null) {
    return deny('incompatible-budget');
  }
  return classification.storyId;
}

function normalizeWindow(
  window: UsageWindowDefinition['window'],
): UsageWindowDefinition['window'] {
  if (window.kind === 'rolling') {
    return window;
  }
  return {
    kind: 'fixed',
    durationSeconds: window.durationSeconds,
    anchorUtc: normalizeFixedAnchorUtc(window.anchorUtc),
  };
}

function selectorSemanticKey(selector: BudgetSelectorV1 | undefined): string {
  if (!selector) {
    return '';
  }
  const parts: string[] = [];
  for (const key of sortOwnKeys(Object.keys(selector))) {
    parts.push(`${key}:${selector[key as keyof BudgetSelectorV1]}`);
  }
  return parts.join('|');
}

function periodSemanticKey(window: UsageWindowDefinition['window']): string {
  if (window.kind === 'rolling') {
    return `rolling:${window.durationSeconds}`;
  }
  return `fixed:${window.durationSeconds}:${normalizeFixedAnchorUtc(window.anchorUtc)}`;
}

function minimumLimit(left: string, right: string): string {
  const leftValue = BigInt(left);
  const rightValue = BigInt(right);
  return (leftValue < rightValue ? leftValue : rightValue).toString();
}

type CandidateEntry = {
  scope: BudgetScopeV1;
  scopeKey: BudgetScopeKeyV1;
  budgetId: string;
  definitionRevision: number;
  metric: UsageMetricNameV1;
  unit: UsageMetricUnitV1;
  window: UsageWindowDefinition['window'];
  selector: BudgetSelectorV1 | undefined;
  limit: string;
  sources: string[];
};

function budgetIdKey(
  scope: BudgetScopeV1,
  scopeKey: BudgetScopeKeyV1,
  budgetId: string,
): string {
  return `${scope}\u0000${scopeKey}\u0000${budgetId}`;
}

function collectCandidates(
  registry: UsageBudgetRegistryV1,
  classification: UsageClassificationV1,
  policy: EffectiveUsagePolicy,
  scopeSnapshots: readonly BudgetScopeSnapshotV1[],
): CandidateEntry[] | UsageAllocationPlanResult {
  const candidates: CandidateEntry[] = [];

  for (const window of policy.windows) {
    if (window.scope === 'story' && classification.storyId === null) {
      return deny('incompatible-budget');
    }
    const scopeKey = scopeKeyForDefinition(window.scope, classification);
    if (isPlanResult(scopeKey)) {
      return scopeKey;
    }
    const normalizedWindow = normalizeWindow(window.window);
    candidates.push({
      scope: window.scope,
      scopeKey,
      budgetId: window.id,
      definitionRevision: window.version,
      metric: window.metric,
      unit: usageMetricUnitsByName[window.metric],
      window: normalizedWindow,
      selector: undefined,
      limit: window.limit,
      sources: [window.source],
    });
  }

  for (const snapshot of scopeSnapshots) {
    for (const definition of snapshot.definitions) {
      if (!validateSelectorRegistered(registry, definition.selector)) {
        return deny('incompatible-budget');
      }
      const scopeKey =
        snapshot.scope === 'platform'
          ? 'platform'
          : snapshot.scopeKey;
      candidates.push({
        scope: definition.scope,
        scopeKey,
        budgetId: definition.id,
        definitionRevision: definition.version,
        metric: definition.metric,
        unit: usageMetricUnitsByName[definition.metric],
        window: normalizeWindow(definition.window),
        selector: definition.selector,
        limit: definition.limit,
        sources: [],
      });
    }
  }

  return candidates;
}

function mergeCandidates(
  candidates: readonly CandidateEntry[],
): CandidateEntry[] | UsageAllocationPlanResult {
  const grouped = new Map<string, CandidateEntry[]>();
  for (const candidate of candidates) {
    const key = budgetIdKey(
      candidate.scope,
      candidate.scopeKey,
      candidate.budgetId,
    );
    const group = grouped.get(key);
    if (group) {
      group.push(candidate);
    } else {
      grouped.set(key, [candidate]);
    }
  }

  const merged: CandidateEntry[] = [];
  for (const group of grouped.values()) {
    const first = group[0];
    if (first === undefined) {
      continue;
    }
    let current: CandidateEntry = first;
    for (const next of group.slice(1)) {
      if (
        current.definitionRevision !== next.definitionRevision ||
        current.metric !== next.metric ||
        selectorSemanticKey(current.selector) !==
          selectorSemanticKey(next.selector) ||
        periodSemanticKey(current.window) !== periodSemanticKey(next.window)
      ) {
        return deny('incompatible-budget');
      }
      current = {
        ...current,
        limit: minimumLimit(current.limit, next.limit),
        sources: sortSources([...current.sources, ...next.sources]),
      };
    }
    merged.push({
      ...current,
      sources: sortSources(current.sources),
    });
  }
  return merged;
}

function resolveOrderedSnapshots(
  classification: UsageClassificationV1,
  scopeSnapshots: readonly BudgetScopeSnapshotV1[],
): BudgetScopeSnapshotV1[] | UsageAllocationPlanResult {
  const requireStory = classification.storyId !== null;
  const platform = scopeSnapshots.find(
    (snapshot) =>
      snapshot.scope === 'platform' && snapshot.scopeKey === 'platform',
  );
  const account = scopeSnapshots.find(
    (snapshot) =>
      snapshot.scope === 'account' &&
      snapshot.scopeKey === classification.accountId,
  );
  const story = requireStory
    ? scopeSnapshots.find(
        (snapshot) =>
          snapshot.scope === 'story' &&
          snapshot.scopeKey === classification.storyId,
      )
    : undefined;

  if (!platform || !account || (requireStory && !story)) {
    return deny('invalid-budget-authority');
  }

  const allowedKeys = new Set([
    `${platform.scope}\u0000${platform.scopeKey}`,
    `${account.scope}\u0000${account.scopeKey}`,
    ...(story ? [`${story.scope}\u0000${story.scopeKey}`] : []),
  ]);

  for (const snapshot of scopeSnapshots) {
    const key = `${snapshot.scope}\u0000${snapshot.scopeKey}`;
    if (!allowedKeys.has(key)) {
      return deny('invalid-budget-authority');
    }
  }

  const duplicates = new Set<string>();
  for (const snapshot of scopeSnapshots) {
    const key = `${snapshot.scope}\u0000${snapshot.scopeKey}`;
    if (duplicates.has(key)) {
      return deny('invalid-budget-authority');
    }
    duplicates.add(key);
  }

  if (requireStory) {
    return [platform, account, story as BudgetScopeSnapshotV1];
  }
  return [platform, account];
}

function sortEntries(
  entries: readonly UsageAllocationPlanEntryV1[],
): UsageAllocationPlanEntryV1[] {
  return [...entries].sort((left, right) => {
    const byScope = compareUtf16(left.scope, right.scope);
    if (byScope !== 0) {
      return byScope;
    }
    const byScopeKey = compareUtf16(left.scopeKey, right.scopeKey);
    if (byScopeKey !== 0) {
      return byScopeKey;
    }
    return compareUtf16(left.budgetId, right.budgetId);
  });
}

const objectPrototype = Object.prototype;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  if (value === null || typeof value !== 'object') {
    return false;
  }
  const prototype = Object.getPrototypeOf(value);
  return prototype === objectPrototype || prototype === null;
}

export function canonicalPlanJson(plan: UsageAllocationPlanV1): string {
  const seen = new WeakSet<object>();

  const serialize = (value: unknown): unknown => {
    if (value === undefined) {
      throw new Error('invalid_json');
    }
    if (value === null) {
      return null;
    }
    if (typeof value === 'boolean' || typeof value === 'string') {
      return value;
    }
    if (typeof value === 'number') {
      if (!Number.isFinite(value) || !Number.isSafeInteger(value)) {
        throw new Error('invalid_json');
      }
      return value;
    }
    if (typeof value === 'bigint') {
      throw new Error('invalid_json');
    }
    if (Array.isArray(value)) {
      return value.map((entry) => serialize(entry));
    }
    if (!isPlainObject(value)) {
      throw new Error('invalid_json');
    }
    if (seen.has(value)) {
      throw new Error('invalid_json');
    }
    seen.add(value);
    const descriptorKeys = Object.getOwnPropertyNames(value);
    for (const key of descriptorKeys) {
      const descriptor = Object.getOwnPropertyDescriptor(value, key);
      if (
        descriptor &&
        (typeof descriptor.get === 'function' ||
          typeof descriptor.set === 'function')
      ) {
        throw new Error('invalid_json');
      }
    }
    const output: Record<string, unknown> = {};
    for (const key of sortOwnKeys(Object.keys(value))) {
      const entry = value[key];
      if (entry === undefined) {
        throw new Error('invalid_json');
      }
      output[key] = serialize(entry);
    }
    seen.delete(value);
    return output;
  };

  return JSON.stringify(serialize(plan));
}

export function resolveUsageAllocationPlan(input: {
  classification: unknown;
  registry: unknown;
  policy: unknown;
  grant: unknown;
  scopeSnapshots: unknown;
  envelope: unknown;
}): UsageAllocationPlanResult {
  // Phase 1 — validate classification, policy, grant, envelope, registry, and scope snapshots.
  const classification = parseOrDeny(
    usageClassificationV1Schema,
    input.classification,
    'invalid-budget-authority',
  );
  if ('kind' in classification) {
    return classification;
  }

  const policyParsed = effectiveUsagePolicySchema.safeParse(input.policy);
  if (!policyParsed.success) {
    return deny('invalid-budget-authority');
  }
  const policy: EffectiveUsagePolicy = policyParsed.data;

  if (policy.route !== classification.route) {
    return deny('invalid-budget-authority');
  }

  const grant = parseOrDeny(
    grantReferenceSchema,
    input.grant,
    'invalid-budget-authority',
  );
  if ('kind' in grant) {
    return grant;
  }

  const envelope = parseOrDeny(
    metricVectorV1Schema,
    input.envelope,
    'invalid-envelope',
  );
  if ('kind' in envelope) {
    return envelope;
  }

  if (!Array.isArray(input.registry)) {
    return deny('invalid-budget-authority');
  }
  const registryEntries: UsageBudgetRegistryEntryV1[] = [];
  for (const entry of input.registry) {
    const parsed = parseOrDeny(
      usageBudgetRegistryEntryV1Schema,
      entry,
      'invalid-budget-authority',
    );
    if (isPlanResult(parsed)) {
      return parsed;
    }
    registryEntries.push(parsed);
  }
  const registry: UsageBudgetRegistryV1 = registryEntries;
  if (!registryHasTuple(registry, classification)) {
    return deny('invalid-budget-authority');
  }

  // Phase 2 — verify scope authority: required snapshots present, keys match, no duplicates.
  if (!Array.isArray(input.scopeSnapshots)) {
    return deny('invalid-budget-authority');
  }
  const parsedSnapshots: BudgetScopeSnapshotV1[] = [];
  for (const snapshot of input.scopeSnapshots) {
    const parsed = parseOrDeny(
      budgetScopeSnapshotV1Schema,
      snapshot,
      'invalid-budget-authority',
    );
    if ('kind' in parsed) {
      return parsed;
    }
    parsedSnapshots.push(parsed);
  }

  const orderedSnapshots = resolveOrderedSnapshots(
    classification,
    parsedSnapshots,
  );
  if ('kind' in orderedSnapshots) {
    return orderedSnapshots;
  }

  // Phase 3 — collect policy and snapshot budget definitions as normalized candidates.
  const allCandidates = collectCandidates(
    registry,
    classification,
    policy,
    parsedSnapshots,
  );
  if ('kind' in allCandidates) {
    return allCandidates;
  }

  // Phase 4 — match selectors and scope keys to the trusted classification.
  const applicable = allCandidates.filter((candidate) => {
    if (!selectorMatches(candidate.selector, classification)) {
      return false;
    }
    if (candidate.scope === 'story' && classification.storyId === null) {
      return false;
    }
    if (candidate.scope === 'account') {
      return candidate.scopeKey === classification.accountId;
    }
    if (candidate.scope === 'story' && classification.storyId !== null) {
      return candidate.scopeKey === classification.storyId;
    }
    return true;
  });

  // Phase 5 — merge compatible entries per budget id by minimum limit and sorted sources.
  const merged = mergeCandidates(applicable);
  if ('kind' in merged) {
    return merged;
  }

  if (merged.length > 100) {
    return deny('budget-plan-limit');
  }

  const entries: UsageAllocationPlanEntryV1[] = [];
  for (const entry of merged) {
    if (!(entry.metric in envelope)) {
      return deny('unsupported-metric');
    }
    try {
      projectMetric(envelope, entry.metric);
    } catch {
      return deny('unsupported-metric');
    }
    entries.push({
      scope: entry.scope,
      scopeKey: entry.scopeKey,
      budgetId: entry.budgetId,
      definitionRevision: entry.definitionRevision,
      metric: entry.metric,
      metricVersion: 1,
      unit: entry.unit,
      window: entry.window,
      ...(entry.selector !== undefined ? { selector: entry.selector } : {}),
      limit: entry.limit,
      reservedQuantity: envelope[entry.metric],
      sources: entry.sources,
    });
  }

  // Phase 6 — attach envelope reservations and emit a canonically sorted allocation plan.
  const plan: UsageAllocationPlanV1 = {
    schemaVersion: 1,
    classification,
    policy,
    grant,
    envelope,
    scopeSnapshots: orderedSnapshots,
    entries: sortEntries(entries),
  };

  return { kind: 'allowed', plan };
}