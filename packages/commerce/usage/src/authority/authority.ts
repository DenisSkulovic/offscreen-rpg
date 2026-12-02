import { and, asc, eq, gt, isNull, or } from 'drizzle-orm';
import type { Transaction } from '@offscreen/db';
import { story } from '@offscreen/story-persistence/stories';
import {
  storytellerCurrentOwnerGrant,
  storytellerCurrentPlatformPolicy,
} from '@offscreen/story-persistence/storyteller';
import {
  assessOwnerGrantAvailability,
  assessPlatformPolicyAvailability,
  parseStorytellerCurrentOwnerGrantRow,
  parseStorytellerCurrentPlatformPolicyRow,
  type StorytellerCurrentOwnerGrantRow,
  type StorytellerCurrentPlatformPolicyRow,
  type StorytellerDispatchRouteEntry,
} from '@offscreen/usage-policy/dispatch-authority-policy';
import {
  usageClassificationV1Schema,
  type BudgetScopeSnapshotV1,
  type UsageClassificationV1,
} from '@offscreen/usage-policy/budget-policy';
import {
  canonicalPlanJson,
  metricVectorV1Schema,
  resolveUsageAllocationPlan,
  usageBudgetRegistryEntryV1Schema,
  type MetricVectorV1,
  type UsageAllocationPlanResult,
  type UsageAllocationPlanV1,
  type UsageBudgetRegistryV1,
} from '@offscreen/usage-policy/budget-policy';
import { resolveEffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy-resolution';
import type { EffectiveUsagePolicy } from '@offscreen/usage-policy/usage-policy';
import { inferenceGrantBinding } from '../schema/authority.js';
import type {
  AdmissionEvidence,
  CustodyCode,
  OperationIntent,
  ProtectedTargetIdentity,
  Result,
  RouteAuthority,
  TrustedAuthority,
} from '../contracts.js';
import { inferenceOperation } from '../schema/operations.js';
import { sha256CanonicalJson, sha256LowerHex } from '../encoding.js';
import { ok, refused } from '../result.js';

export const E1_SOURCE_DIGEST =
  '05a48763efdad0f56f43a62e65b811d1422f04788eff08a45b6e1333d5d357ae' as const;

function trustedBudgetRegistry(
  classification: UsageClassificationV1,
): UsageBudgetRegistryV1 {
  return Object.freeze(
    usageBudgetRegistryEntryV1Schema.array().length(1).parse([
      {
        capability: classification.capability,
        route: classification.route,
        model: classification.model,
        provider: classification.provider,
        purpose: classification.purpose,
      },
    ]),
  );
}

export type GrantApprovalTuple = Readonly<{
  schemaVersion: 1;
  operationId: string;
  grantId: string;
  grantRevision: number;
  ownerId: string;
  accountId: string;
  runId: string;
  storyId: string | null;
  purpose: string;
  recipeId: 'direct.v1' | 'read-then-result.v1';
  routeId: string;
  routeRevision: number;
  priceVersion: string;
  routeHash: string;
  executionPolicyDigest: string;
  sourceDigest: string;
  requestedFundingMode: string;
  expiresAtMs: number;
}>;

export type GrantBindingRecord = Readonly<{
  operationId: string;
  grantId: string;
  grantRevision: number;
  ownerId: string;
  accountId: string;
  runId: string;
  purpose: string;
  routeId: string;
  recipeId: 'direct.v1' | 'read-then-result.v1';
  storyId: string | null;
  expiresAt: Date;
  approvalIdentity: string;
  approvalHash: string;
}>;

export type ResolvedCurrentAuthority = Readonly<{
  platformId: string;
  platformRevision: number;
  platform: StorytellerCurrentPlatformPolicyRow;
  grantId: string;
  grantRevision: number;
  grant: StorytellerCurrentOwnerGrantRow;
  policy: EffectiveUsagePolicy;
  routeEntry: StorytellerDispatchRouteEntry;
}>;

export function computeExecutionPolicyDigest(route: RouteAuthority): string {
  return sha256CanonicalJson({
    routeId: route.routeId,
    routeRevision: route.routeRevision,
    priceVersion: route.priceVersion,
    model: route.model,
    provider: route.provider,
    issuer: route.issuer,
    perAttempt: route.perAttempt,
    recipeEnvelopes: route.recipeEnvelopes,
    maxWireBytes: route.maxWireBytes,
  });
}

export function verifyTrustedRouteDigests(route: RouteAuthority): boolean {
  if (route.sourceDigest !== E1_SOURCE_DIGEST) {
    return false;
  }
  return route.executionPolicyDigest === computeExecutionPolicyDigest(route);
}

export function buildGrantApprovalTuple(input: {
  binding: GrantBindingRecord;
  grant: StorytellerCurrentOwnerGrantRow;
  route: RouteAuthority;
}): GrantApprovalTuple {
  return {
    schemaVersion: 1,
    operationId: input.binding.operationId,
    grantId: input.binding.grantId,
    grantRevision: input.grant.revision,
    ownerId: input.binding.ownerId,
    accountId: input.binding.accountId,
    runId: input.binding.runId,
    storyId: input.binding.storyId,
    purpose: input.binding.purpose,
    recipeId: input.binding.recipeId,
    routeId: input.binding.routeId,
    routeRevision: input.route.routeRevision,
    priceVersion: input.route.priceVersion,
    routeHash: input.route.routeHash,
    executionPolicyDigest: input.route.executionPolicyDigest,
    sourceDigest: input.route.sourceDigest,
    requestedFundingMode: input.grant.requestedFundingMode,
    expiresAtMs: input.binding.expiresAt.getTime(),
  };
}

export function computeGrantApprovalHash(tuple: GrantApprovalTuple): string {
  return sha256CanonicalJson(tuple);
}

export function approvalIdentityFromHash(approvalHash: string): string {
  return `inference-e1:${approvalHash}`;
}

export function verifyIssuedGrantApproval(input: {
  grant: StorytellerCurrentOwnerGrantRow;
  binding: GrantBindingRecord;
  route: RouteAuthority;
  target: ProtectedTargetIdentity;
  now?: Date;
}): Result<GrantApprovalTuple> {
  const now = input.now ?? new Date();
  if (input.grant.operatorId !== input.target.grantIssuerId) {
    return refused('not-authorized');
  }
  const availability = assessOwnerGrantAvailability(input.grant, now);
  if (availability !== 'available') {
    return refused('not-authorized');
  }
  if (!verifyTrustedRouteDigests(input.route)) {
    return refused('authority-drift');
  }
  if (
    input.grant.id !== input.binding.grantId ||
    input.grant.revision !== input.binding.grantRevision ||
    input.grant.userId !== input.binding.ownerId ||
    input.grant.accountId !== input.binding.accountId ||
    input.grant.runId !== input.binding.runId ||
    input.grant.requestedRoute !== input.binding.routeId
  ) {
    return refused('not-authorized');
  }
  if (input.binding.expiresAt.getTime() <= now.getTime()) {
    return refused('deadline');
  }
  const tuple = buildGrantApprovalTuple({
    binding: input.binding,
    grant: input.grant,
    route: input.route,
  });
  const approvalHash = computeGrantApprovalHash(tuple);
  const expectedIdentity = approvalIdentityFromHash(approvalHash);
  if (
    input.grant.approvalIdentity !== expectedIdentity ||
    input.binding.approvalHash !== approvalHash ||
    input.binding.approvalIdentity !== expectedIdentity
  ) {
    return refused('not-authorized');
  }
  return ok(tuple);
}

export function verifyRouteMapEntry(
  entry: StorytellerDispatchRouteEntry,
  route: RouteAuthority,
): boolean {
  return (
    entry.route === route.routeId &&
    entry.model === route.model &&
    entry.provider === route.provider &&
    entry.priceVersion === route.priceVersion &&
    entry.sourceDigest === E1_SOURCE_DIGEST &&
    entry.executionPolicyDigest === computeExecutionPolicyDigest(route)
  );
}

export function computePlanHash(plan: UsageAllocationPlanV1): string {
  return sha256LowerHex(canonicalPlanJson(plan));
}

export function resolveAllocationPlanFromAuthority(input: {
  classification: UsageClassificationV1;
  policy: EffectiveUsagePolicy;
  grant: { id: string; revision: number };
  scopeSnapshots: readonly BudgetScopeSnapshotV1[];
  envelope: MetricVectorV1;
}): UsageAllocationPlanResult {
  return resolveUsageAllocationPlan({
    classification: input.classification,
    registry: trustedBudgetRegistry(input.classification),
    policy: input.policy,
    grant: input.grant,
    scopeSnapshots: input.scopeSnapshots,
    envelope: input.envelope,
  });
}

export function freezeTrustedAuthority(authority: TrustedAuthority): TrustedAuthority {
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

export async function loadCurrentPlatformPolicy(
  tx: Transaction,
): Promise<Result<{ id: string; row: StorytellerCurrentPlatformPolicyRow }>> {
  const rows = await tx
    .select()
    .from(storytellerCurrentPlatformPolicy)
    .where(eq(storytellerCurrentPlatformPolicy.enabled, true))
    .limit(2);
  if (rows.length !== 1) {
    return refused('not-authorized');
  }
  const row = rows[0];
  if (!row) {
    return refused('not-authorized');
  }
  try {
    return ok({
      id: row.id,
      row: parseStorytellerCurrentPlatformPolicyRow({
        revision: row.revision,
        profile: row.profile,
        routeMap: row.routeMap,
        enabled: row.enabled,
      }),
    });
  } catch {
    return refused('invalid-state');
  }
}

export async function loadCurrentOwnerGrant(
  tx: Transaction,
  grantId: string,
  ownerId: string,
  accountId: string,
  runId: string,
  now: Date,
): Promise<Result<StorytellerCurrentOwnerGrantRow>> {
  const active = await tx
    .select()
    .from(storytellerCurrentOwnerGrant)
    .where(
      and(
        eq(storytellerCurrentOwnerGrant.userId, ownerId),
        eq(storytellerCurrentOwnerGrant.accountId, accountId),
        eq(storytellerCurrentOwnerGrant.runId, runId),
        eq(storytellerCurrentOwnerGrant.enabled, true),
        isNull(storytellerCurrentOwnerGrant.revokedAt),
        or(
          eq(storytellerCurrentOwnerGrant.noExpiry, true),
          gt(storytellerCurrentOwnerGrant.expiresAt, now),
        ),
      ),
    )
    .orderBy(asc(storytellerCurrentOwnerGrant.id))
    .limit(2);
  if (active.length !== 1 || active[0]?.id !== grantId) {
    return refused('not-authorized');
  }
  const [exact] = await tx
    .select()
    .from(storytellerCurrentOwnerGrant)
    .where(eq(storytellerCurrentOwnerGrant.id, grantId))
    .limit(1);
  if (!exact) {
    return refused('not-authorized');
  }
  try {
    return ok(
      parseStorytellerCurrentOwnerGrantRow({
        id: exact.id,
        revision: exact.revision,
        userId: exact.userId,
        accountId: exact.accountId,
        runId: exact.runId,
        entitlementProfile: exact.entitlementProfile,
        restrictions: exact.restrictions,
        enabled: exact.enabled,
        revokedAt: exact.revokedAt?.toISOString() ?? null,
        noExpiry: exact.noExpiry,
        expiresAt: exact.expiresAt?.toISOString() ?? null,
        requestedRoute: exact.requestedRoute,
        requestedFundingMode: exact.requestedFundingMode,
        operatorId: exact.operatorId,
        approvalIdentity: exact.approvalIdentity,
      }),
    );
  } catch {
    return refused('invalid-state');
  }
}

export async function loadGrantBinding(
  tx: Transaction,
  operationId: string,
): Promise<Result<GrantBindingRecord | null>> {
  const [row] = await tx
    .select()
    .from(inferenceGrantBinding)
    .where(eq(inferenceGrantBinding.operationId, operationId))
    .limit(1);
  if (!row) {
    return ok(null);
  }
  return ok({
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
  });
}

async function verifyStoryOwner(
  tx: Transaction,
  storyId: string,
  ownerId: string,
): Promise<boolean> {
  const [storyRow] = await tx
    .select({ ownerId: story.ownerId })
    .from(story)
    .where(eq(story.id, storyId))
    .limit(1);
  return storyRow?.ownerId === ownerId;
}

export async function resolveCurrentAuthority(
  tx: Transaction,
  input: {
    grantId: string;
    ownerId: string;
    accountId: string;
    runId: string;
    route: RouteAuthority;
    dbNow: Date;
  },
): Promise<Result<ResolvedCurrentAuthority>> {
  const platformResult = await loadCurrentPlatformPolicy(tx);
  if (platformResult.kind !== 'ok') {
    return platformResult;
  }
  const platformAvailability = assessPlatformPolicyAvailability(
    platformResult.value.row,
  );
  if (platformAvailability !== 'available') {
    return refused('not-authorized');
  }
  const grantResult = await loadCurrentOwnerGrant(
    tx,
    input.grantId,
    input.ownerId,
    input.accountId,
    input.runId,
    input.dbNow,
  );
  if (grantResult.kind !== 'ok') {
    return grantResult;
  }
  const routeEntry = platformResult.value.row.routeMap.routes.find(
    (entry) => entry.route === input.route.routeId,
  );
  if (!routeEntry || !verifyRouteMapEntry(routeEntry, input.route)) {
    return refused('authority-drift');
  }
  if (
    grantResult.value.requestedRoute !== input.route.routeId ||
    !routeEntry.fundingModes.includes(grantResult.value.requestedFundingMode)
  ) {
    return refused('not-authorized');
  }
  const policyResolution = resolveEffectiveUsagePolicy({
    platform: platformResult.value.row.profile,
    entitlement: grantResult.value.entitlementProfile,
    restrictions: grantResult.value.restrictions,
    requestedRoute: grantResult.value.requestedRoute,
    requestedFundingMode: grantResult.value.requestedFundingMode,
  });
  if (policyResolution.kind !== 'allowed') {
    return refused('insufficient-allowance');
  }
  return ok({
    platformId: platformResult.value.id,
    platformRevision: platformResult.value.row.revision,
    platform: platformResult.value.row,
    grantId: grantResult.value.id,
    grantRevision: grantResult.value.revision,
    grant: grantResult.value,
    policy: policyResolution.policy,
    routeEntry,
  });
}

export function verifyAdmissionAgainstAuthority(input: {
  intent: OperationIntent;
  evidence: AdmissionEvidence;
  authority: ResolvedCurrentAuthority;
  route: RouteAuthority;
}): Result<void> {
  if (input.evidence.dispatchMode !== 'unheld-guarded-fixture') {
    return refused('not-authorized');
  }
  if (
    input.evidence.operationId !== input.intent.operationId ||
    input.evidence.grantId !== input.intent.grantId ||
    input.evidence.ownerId !== input.intent.ownerId ||
    input.evidence.accountId !== input.intent.accountId ||
    input.evidence.runId !== input.intent.runId ||
    input.evidence.storyId !== input.intent.storyId ||
    input.evidence.purpose !== input.intent.purpose ||
    input.evidence.recipeId !== input.intent.recipeId ||
    input.evidence.grantRevision !== input.authority.grantRevision
  ) {
    return refused('invalid-binding');
  }
  if (input.route.sourceDigest !== E1_SOURCE_DIGEST) {
    return refused('authority-drift');
  }
  return ok(undefined);
}

export function buildUsageClassification(input: {
  purpose: string;
  accountId: string;
  storyId: string | null;
  route: RouteAuthority;
}): Result<UsageClassificationV1> {
  try {
    return ok(
      usageClassificationV1Schema.parse({
        capability: 'text.generate',
        route: input.route.routeId,
        model: input.route.model,
        provider: input.route.provider,
        purpose: input.purpose,
        accountId: input.accountId,
        storyId: input.storyId,
      }),
    );
  } catch {
    return refused('invalid-binding');
  }
}

export async function verifyStoryMembership(
  tx: Transaction,
  storyId: string | null,
  ownerId: string,
): Promise<Result<void>> {
  if (storyId === null) {
    return ok(undefined);
  }
  const allowed = await verifyStoryOwner(tx, storyId, ownerId);
  return allowed ? ok(undefined) : refused('not-authorized');
}

export function parseOperationEnvelope(
  envelope: unknown,
): Result<MetricVectorV1> {
  try {
    return ok(metricVectorV1Schema.parse(envelope));
  } catch {
    return refused('invalid-binding');
  }
}

export type AuthorityVectorV1 = Readonly<{
  schemaVersion: 1;
  sourceDigest: string;
}>;

export function activationReceiptMatches(
  stored: unknown,
  fixture: NonNullable<TrustedAuthority['fixtureActivation']>,
): boolean {
  if (typeof stored !== 'object' || stored === null) {
    return false;
  }
  const row = stored as Record<string, unknown>;
  return (
    row.runId === fixture.runId &&
    row.sourceSha === fixture.sourceSha &&
    row.verifiedEvidenceDigest === fixture.verifiedEvidenceDigest
  );
}

export function envelopeForRecipe(
  authority: TrustedAuthority,
  recipeId: AdmissionEvidence['recipeId'],
): Result<MetricVectorV1> {
  const recipeEnvelope =
    authority.route.recipeEnvelopes[
      recipeId === 'read-then-result.v1' ? 'read-then-result.v1' : 'direct.v1'
    ];
  if (recipeEnvelope === undefined) {
    return refused('invalid-binding');
  }
  return parseOperationEnvelope(recipeEnvelope);
}

export function parseAuthorityVector(
  value: unknown,
): Result<AuthorityVectorV1> {
  if (typeof value !== 'object' || value === null) {
    return refused('authority-drift');
  }
  const row = value as Record<string, unknown>;
  if (row.schemaVersion !== 1 || typeof row.sourceDigest !== 'string') {
    return refused('authority-drift');
  }
  if (row.sourceDigest !== E1_SOURCE_DIGEST) {
    return refused('authority-drift');
  }
  return ok({
    schemaVersion: 1,
    sourceDigest: row.sourceDigest,
  });
}

export function loadVerifiedPlan(
  operation: typeof inferenceOperation.$inferSelect,
): Result<UsageAllocationPlanV1> {
  if (typeof operation.plan !== 'object' || operation.plan === null) {
    return refused('invalid-receipt');
  }
  const plan = operation.plan as UsageAllocationPlanV1;
  try {
    if (computePlanHash(plan) !== operation.planHash) {
      return refused('receipt-conflict');
    }
  } catch {
    return refused('invalid-receipt');
  }
  return ok(plan);
}

export async function readGrantBindingForVerification(
  tx: Transaction,
  operationId: string,
  evidence: AdmissionEvidence,
  route: RouteAuthority,
  target: ProtectedTargetIdentity,
  dbNow: Date,
): Promise<Result<GrantApprovalTuple>> {
  const bindingResult = await loadGrantBinding(tx, operationId);
  if (bindingResult.kind !== 'ok' || bindingResult.value === null) {
    return refused('not-authorized');
  }
  if (
    bindingResult.value.operationId !== evidence.operationId ||
    bindingResult.value.grantId !== evidence.grantId ||
    bindingResult.value.ownerId !== evidence.ownerId ||
    bindingResult.value.accountId !== evidence.accountId ||
    bindingResult.value.runId !== evidence.runId ||
    bindingResult.value.storyId !== evidence.storyId ||
    bindingResult.value.purpose !== evidence.purpose
  ) {
    return refused('invalid-binding');
  }
  const authority = await resolveCurrentAuthority(tx, {
    grantId: bindingResult.value.grantId,
    ownerId: bindingResult.value.ownerId,
    accountId: bindingResult.value.accountId,
    runId: bindingResult.value.runId,
    route,
    dbNow,
  });
  if (authority.kind !== 'ok') {
    return authority;
  }
  return verifyIssuedGrantApproval({
    grant: authority.value.grant,
    binding: bindingResult.value,
    route,
    target,
    now: dbNow,
  });
}
