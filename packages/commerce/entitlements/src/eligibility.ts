import { z } from 'zod';

const token = z.string().regex(/^[a-z0-9][a-z0-9._:-]{0,99}$/);
const opaqueId = z.string().min(1).max(200);
const revision = z.string().regex(/^[1-9][0-9]{0,17}$/);
const capability = z.literal('text.generate');

const timestamp = z.iso
  .datetime({ precision: 3 })
  .refine(
    (value) =>
      Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString() === value,
  );

const routeRef = z.strictObject({ routeId: token, routeVersion: token });
const resource = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('non-story') }),
  z.strictObject({ kind: z.literal('story'), storyId: opaqueId }),
]);

const restrictionBase = {
  schemaVersion: z.literal(1),
  id: token,
  revision,
};

const routeList = z
  .array(routeRef)
  .max(20)
  .refine(
    (routes) =>
      new Set(routes.map((r) => `${r.routeId}\u0000${r.routeVersion}`)).size ===
      routes.length,
  );

const restriction = z.discriminatedUnion('kind', [
  z.strictObject({
    ...restrictionBase,
    kind: z.literal('enabled'),
    value: z.boolean(),
  }),
  z.strictObject({
    ...restrictionBase,
    kind: z.literal('routes'),
    values: routeList,
  }),
  z.strictObject({
    ...restrictionBase,
    kind: z.literal('purpose'),
    value: token,
  }),
  z.strictObject({
    ...restrictionBase,
    kind: z.literal('resource'),
    value: resource,
  }),
]);

const restrictionList = z
  .array(restriction)
  .max(20)
  .refine((rules) => new Set(rules.map((r) => r.id)).size === rules.length);

const request = z.strictObject({
  accountId: z.uuid(),
  beneficiaryUserId: opaqueId,
  capability,
  routeId: token,
  routeVersion: token,
  purpose: token,
  resource,
});

const capabilityList = z.array(capability).max(1);

const platform = z.strictObject({
  schemaVersion: z.literal(1),
  scope: z.literal('platform'),
  scopeKey: z.literal('platform'),
  revision,
  enabled: z.boolean(),
  capabilities: capabilityList,
  allowedRoutes: routeList,
  restrictions: restrictionList,
});

const account = z.strictObject({
  schemaVersion: z.literal(1),
  scope: z.literal('account'),
  scopeKey: z.uuid(),
  revision,
  enabled: z.boolean(),
  capabilities: capabilityList,
  allowedRoutes: routeList,
  restrictions: restrictionList,
});

const story = z.strictObject({
  schemaVersion: z.literal(1),
  scope: z.literal('story'),
  scopeKey: opaqueId,
  revision,
  restrictions: restrictionList,
});

const expiry = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('never') }),
  z.strictObject({ kind: z.literal('at'), at: timestamp }),
]);

const accountGrant = z.strictObject({
  schemaVersion: z.literal(1),
  scope: z.literal('account'),
  id: z.uuid(),
  revision,
  accountId: z.uuid(),
  beneficiaryUserId: opaqueId,
  capability,
  enabled: z.boolean(),
  revokedAt: timestamp.nullable(),
  expiry,
  issuerId: opaqueId,
  approvalId: opaqueId,
  purpose: token.optional(),
  resource: resource.optional(),
  restrictions: restrictionList,
});

const currentAuthority = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('unavailable') }),
  z.strictObject({ kind: z.literal('stale') }),
  z.strictObject({
    kind: z.literal('current'),
    schemaVersion: z.literal(1),
    platform,
    account,
    story: story.nullable(),
    accountGrant,
    operationGrant: z.strictObject({
      requiredByPolicy: z.literal(false),
      applicableGrant: z.null(),
    }),
  }),
]);

export type EligibilityRequest = z.infer<typeof request>;
export type CurrentAuthority = z.infer<typeof currentAuthority>;
export type Restriction = z.infer<typeof restriction>;

type Timestamp = string;
type RouteRef = z.infer<typeof routeRef>;
type Resource = z.infer<typeof resource>;

interface ScopeRef {
  readonly scope: 'platform' | 'account' | 'story';
  readonly scopeKey: string;
  readonly revision: string;
}

export interface EligibilityEvidence {
  readonly request: EligibilityRequest;
  readonly decisionTime: Timestamp;
  readonly scopes: readonly ScopeRef[];
  readonly accountGrant: {
    readonly id: string;
    readonly revision: string;
    readonly accountId: string;
    readonly beneficiaryUserId: string;
    readonly issuerId: string;
    readonly approvalId: string;
  };
  readonly operationGrant: {
    readonly requiredByPolicy: false;
    readonly applicableGrant: null;
  };
  readonly earliestExpiry: Timestamp | null;
}

export interface EffectiveRestrictions {
  readonly capability: 'text.generate';
  readonly allowedRoutes: readonly RouteRef[];
  readonly purpose: string;
  readonly resource: Resource;
  readonly earliestExpiry: Timestamp | null;
  readonly appliedRestrictions: readonly {
    readonly source:
      | { readonly kind: 'scope'; readonly scope: ScopeRef }
      | {
          readonly kind: 'account-grant';
          readonly grantId: string;
          readonly revision: string;
        };
    readonly rule: Restriction;
  }[];
}

export type EligibilityResult =
  | { readonly kind: 'unavailable' }
  | {
      readonly kind: 'denied';
      readonly reason:
        | 'invalid-request'
        | 'invalid-time'
        | 'invalid-authority'
        | 'stale-authority'
        | 'scope-mismatch'
        | 'grant-mismatch'
        | 'grant-inactive'
        | 'capability-denied'
        | 'restriction-denied'
        | 'route-denied';
    }
  | {
      readonly kind: 'eligible';
      readonly evidence: EligibilityEvidence;
      readonly effective: EffectiveRestrictions;
    };

type DenialReason = Extract<EligibilityResult, { kind: 'denied' }>['reason'];

const denied = (reason: DenialReason): EligibilityResult => ({
  kind: 'denied',
  reason,
});

const compareText = (a: string, b: string): number => {
  if (a === b) {
    return 0;
  }
  return a < b ? -1 : 1;
};

const compareRoutes = (a: RouteRef, b: RouteRef): number =>
  compareText(a.routeId, b.routeId) ||
  compareText(a.routeVersion, b.routeVersion);

const sameRoute = (a: RouteRef, b: RouteRef): boolean =>
  a.routeId === b.routeId && a.routeVersion === b.routeVersion;

const sameResource = (a: Resource, b: Resource): boolean =>
  a.kind === 'story'
    ? b.kind === 'story' && a.storyId === b.storyId
    : b.kind === 'non-story';

const intersect = (
  current: readonly RouteRef[],
  other: readonly RouteRef[],
): RouteRef[] =>
  current.filter((route) => other.some((r) => sameRoute(r, route)));

export function resolveEligibility(
  requestInput: unknown,
  currentAuthorityInput: unknown,
  decisionTime: unknown,
): EligibilityResult {
  const requestResult = request.safeParse(requestInput);
  if (!requestResult.success) {
    return denied('invalid-request');
  }
  const req = requestResult.data;

  if (!(decisionTime instanceof Date)) {
    return denied('invalid-time');
  }
  const decisionMs = decisionTime.getTime();
  if (!Number.isFinite(decisionMs)) {
    return denied('invalid-time');
  }
  const timeResult = timestamp.safeParse(new Date(decisionMs).toISOString());
  if (!timeResult.success) {
    return denied('invalid-time');
  }
  const decisionTimestamp = timeResult.data;

  const authorityResult = currentAuthority.safeParse(currentAuthorityInput);
  if (!authorityResult.success) {
    return denied('invalid-authority');
  }
  const authority = authorityResult.data;
  if (authority.kind === 'unavailable') {
    return { kind: 'unavailable' };
  }
  if (authority.kind === 'stale') {
    return denied('stale-authority');
  }

  const {
    platform: plat,
    account: acct,
    story: scopeStory,
    accountGrant: grant,
  } = authority;

  if (acct.scopeKey !== req.accountId) {
    return denied('scope-mismatch');
  }
  if (req.resource.kind === 'story') {
    if (scopeStory?.scopeKey !== req.resource.storyId) {
      return denied('scope-mismatch');
    }
  } else if (scopeStory !== null) {
    return denied('scope-mismatch');
  }

  if (
    grant.accountId !== req.accountId ||
    grant.beneficiaryUserId !== req.beneficiaryUserId ||
    grant.capability !== req.capability ||
    (grant.purpose !== undefined && grant.purpose !== req.purpose) ||
    (grant.resource !== undefined &&
      !sameResource(grant.resource, req.resource))
  ) {
    return denied('grant-mismatch');
  }

  if (
    !grant.enabled ||
    grant.revokedAt !== null ||
    (grant.expiry.kind === 'at' && decisionMs >= Date.parse(grant.expiry.at))
  ) {
    return denied('grant-inactive');
  }

  if (
    !plat.enabled ||
    !acct.enabled ||
    !plat.capabilities.includes(req.capability) ||
    !acct.capabilities.includes(req.capability)
  ) {
    return denied('capability-denied');
  }

  const platformRef: ScopeRef = {
    scope: 'platform',
    scopeKey: plat.scopeKey,
    revision: plat.revision,
  };
  const accountRef: ScopeRef = {
    scope: 'account',
    scopeKey: acct.scopeKey,
    revision: acct.revision,
  };
  const storyRef: ScopeRef | null =
    scopeStory === null
      ? null
      : {
          scope: 'story',
          scopeKey: scopeStory.scopeKey,
          revision: scopeStory.revision,
        };

  const sources: {
    source: EffectiveRestrictions['appliedRestrictions'][number]['source'];
    restrictions: readonly Restriction[];
  }[] = [
    {
      source: { kind: 'scope', scope: platformRef },
      restrictions: plat.restrictions,
    },
    {
      source: { kind: 'scope', scope: accountRef },
      restrictions: acct.restrictions,
    },
  ];
  if (scopeStory !== null && storyRef !== null) {
    sources.push({
      source: { kind: 'scope', scope: storyRef },
      restrictions: scopeStory.restrictions,
    });
  }
  sources.push({
    source: {
      kind: 'account-grant',
      grantId: grant.id,
      revision: grant.revision,
    },
    restrictions: grant.restrictions,
  });

  let routes = intersect(plat.allowedRoutes, acct.allowedRoutes);
  const applied: {
    source: EffectiveRestrictions['appliedRestrictions'][number]['source'];
    rule: Restriction;
  }[] = [];

  for (const { source, restrictions } of sources) {
    const ordered = [...restrictions].sort((a, b) => compareText(a.id, b.id));
    for (const rule of ordered) {
      switch (rule.kind) {
        case 'enabled':
          if (!rule.value) {
            return denied('restriction-denied');
          }
          applied.push({ source, rule });
          break;
        case 'purpose':
          if (rule.value !== req.purpose) {
            return denied('restriction-denied');
          }
          applied.push({ source, rule });
          break;
        case 'resource':
          if (!sameResource(rule.value, req.resource)) {
            return denied('restriction-denied');
          }
          applied.push({ source, rule });
          break;
        case 'routes': {
          const values = [...rule.values].sort(compareRoutes);
          routes = intersect(routes, values);
          applied.push({ source, rule: { ...rule, values } });
          break;
        }
      }
    }
  }

  const requested: RouteRef = {
    routeId: req.routeId,
    routeVersion: req.routeVersion,
  };
  if (!routes.some((route) => sameRoute(route, requested))) {
    return denied('route-denied');
  }

  const earliestExpiry = grant.expiry.kind === 'at' ? grant.expiry.at : null;

  return {
    kind: 'eligible',
    evidence: {
      request: req,
      decisionTime: decisionTimestamp,
      scopes:
        storyRef === null
          ? [platformRef, accountRef]
          : [platformRef, accountRef, storyRef],
      accountGrant: {
        id: grant.id,
        revision: grant.revision,
        accountId: grant.accountId,
        beneficiaryUserId: grant.beneficiaryUserId,
        issuerId: grant.issuerId,
        approvalId: grant.approvalId,
      },
      operationGrant: { requiredByPolicy: false, applicableGrant: null },
      earliestExpiry,
    },
    effective: {
      capability: req.capability,
      allowedRoutes: [...routes].sort(compareRoutes),
      purpose: req.purpose,
      resource: req.resource,
      earliestExpiry,
      appliedRestrictions: applied,
    },
  };
}
