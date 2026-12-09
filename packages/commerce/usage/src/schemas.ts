import { createHash } from 'node:crypto';
import { z } from 'zod';

/*
 * Strict, versioned shapes for everything Usage stores as JSON or hashes. Money
 * amounts and revisions are decimal strings (never Number); every shape is
 * bounded; unknown fields are rejected.
 */

const utf8Length = (value: string) => Buffer.byteLength(value, 'utf8');
const MAX_BIGINT = 9223372036854775807n;

const boundedText = (max: number) =>
  z.string().refine((value) => {
    const length = utf8Length(value);
    return length >= 1 && length <= max;
  }, `1..${max} UTF-8 bytes`);
/** Opaque exact identifier, 1..256 bytes. */
export const textId = boundedText(256);
const shortText = boundedText(128);
export const reasonText = boundedText(1024);
export const digestSchema = z.string().regex(/^[0-9a-f]{64}$/);
const uuidSchema = z.uuid();
const instant = z.iso.datetime();

const bigintString = (min: bigint) =>
  z
    .string()
    .regex(/^(0|[1-9][0-9]*)$/)
    .refine((value) => {
      const parsed = BigInt(value);
      return parsed >= min && parsed <= MAX_BIGINT;
    }, 'out of bigint range');
/** Positive bigint as decimal string (revisions, reservations, caps). */
export const positiveBigint = bigintString(1n);
/** Non-negative bigint as decimal string (rule caps may be zero). */
export const nonNegativeBigint = bigintString(0n);

const boundedList = <T extends z.ZodType>(item: T, max: number) =>
  z.array(item).max(max);

export const scopeKindSchema = z.enum(['platform', 'account', 'story']);
export type ScopeKind = z.infer<typeof scopeKindSchema>;

/* ---------- Money rules ---------- */

const selectorSchema = z.strictObject({
  capability: shortText.optional(),
  routeId: textId.optional(),
  providerId: textId.optional(),
  modelId: textId.optional(),
  purpose: shortText.optional(),
});

const durationSeconds = z.number().int().positive();

export const windowSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('lifetime') }),
  z.strictObject({
    kind: z.literal('local_day'),
    zone: z.literal('Europe/Vilnius'),
  }),
  z.strictObject({
    kind: z.literal('anchored_duration'),
    durationSeconds,
    anchor: instant,
  }),
  z.strictObject({ kind: z.literal('rolling'), durationSeconds }),
]);

export const moneyRuleSchema = z.strictObject({
  key: shortText,
  limitMicrousd: nonNegativeBigint,
  selector: selectorSchema.optional(),
  window: windowSchema,
});
export type MoneyRule = z.infer<typeof moneyRuleSchema>;

export const policyRulesSchema = boundedList(moneyRuleSchema, 20).refine(
  (rules) => new Set(rules.map((rule) => rule.key)).size === rules.length,
  'duplicate rule key',
);

export const scopeRevisionSchema = z.strictObject({
  scopeKind: scopeKindSchema,
  scopeKey: textId,
  revision: positiveBigint,
  digest: digestSchema,
});
export type ScopeRevision = z.infer<typeof scopeRevisionSchema>;

export const scopeRevisionVectorSchema = boundedList(scopeRevisionSchema, 100);

/* ---------- Binding, quote, admission ---------- */

export const executionBindingSchema = z.strictObject({
  executionInvocationId: uuidSchema,
  method: shortText,
  endpoint: textId,
  headerDigest: digestSchema,
  bytesDigest: digestSchema,
});
export type ExecutionBinding = z.infer<typeof executionBindingSchema>;

const measurementSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('known'),
    unit: shortText,
    maximum: positiveBigint,
  }),
  z.strictObject({ state: z.literal('unavailable'), unit: shortText }),
]);

export const quoteSchema = z.strictObject({
  version: z.literal(1),
  currency: z.literal('USD'),
  priceDigest: digestSchema,
  routeId: textId,
  routeVersion: textId,
  issuer: textId,
  billingNamespace: textId,
  boundMicrousd: positiveBigint,
  expiresAt: instant,
  nativeUnitMaxima: boundedList(measurementSchema, 20),
  wireDigest: digestSchema,
  executionBinding: executionBindingSchema,
});
export type Quote = z.infer<typeof quoteSchema>;

export const attemptBindingSchema = z.strictObject({
  taskNamespace: shortText,
  taskId: textId,
  operationId: uuidSchema,
  logicalAttemptId: textId,
  physicalDispatchKey: textId,
  execution: executionBindingSchema,
  routeId: textId,
  routeVersion: textId,
  priceDigest: digestSchema,
  issuer: textId,
  billingNamespace: textId,
  quoteDigest: digestSchema,
  deadline: instant,
});
export type AttemptBinding = z.infer<typeof attemptBindingSchema>;

export const livePermissionAssociationSchema = z.strictObject({
  livePermissionId: uuidSchema,
  livePermissionDigest: digestSchema,
  liveMissionKey: shortText,
});
export type LivePermissionAssociation = z.infer<
  typeof livePermissionAssociationSchema
>;

export const admissionSchema = z
  .strictObject({
    version: z.literal(1),
    taskNamespace: shortText,
    taskId: textId,
    accountId: uuidSchema,
    laneId: uuidSchema,
    actorId: textId,
    beneficiaryUserId: textId,
    purpose: shortText,
    storyId: textId.nullable(),
    capability: shortText,
    routeId: textId,
    routeVersion: textId,
    providerId: textId,
    modelId: textId,
    priceDigest: digestSchema,
    scopeRevisions: scopeRevisionVectorSchema,
    executionInvocationId: uuidSchema,
    capMicrousd: positiveBigint,
    maxPhysicalDispatches: z.number().int().min(1).max(1000),
    expiresAt: instant,
    livePermissionId: uuidSchema.optional(),
    livePermissionDigest: digestSchema.optional(),
    liveMissionKey: shortText.optional(),
  })
  .refine((value) => {
    const parts = [
      value.livePermissionId,
      value.livePermissionDigest,
      value.liveMissionKey,
    ];
    const present = parts.filter((part) => part !== undefined);
    return present.length === 0 || present.length === 3;
  }, 'live permission association is all-or-nothing');
export type Admission = z.infer<typeof admissionSchema>;

/** Optional live spending permission bound to an operation admission. */
export function livePermissionAssociationOf(
  admission: Pick<
    Admission,
    'livePermissionId' | 'livePermissionDigest' | 'liveMissionKey'
  >,
): LivePermissionAssociation | undefined {
  if (
    admission.livePermissionId === undefined &&
    admission.livePermissionDigest === undefined &&
    admission.liveMissionKey === undefined
  ) {
    return undefined;
  }
  const parsed = livePermissionAssociationSchema.safeParse({
    livePermissionId: admission.livePermissionId,
    livePermissionDigest: admission.livePermissionDigest,
    liveMissionKey: admission.liveMissionKey,
  });
  return parsed.success ? parsed.data : undefined;
}

/** Canonical admission digest input; omits association fields when absent. */
export function admissionDigestPayload(
  admission: Admission,
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    version: admission.version,
    taskNamespace: admission.taskNamespace,
    taskId: admission.taskId,
    accountId: admission.accountId,
    laneId: admission.laneId,
    actorId: admission.actorId,
    beneficiaryUserId: admission.beneficiaryUserId,
    purpose: admission.purpose,
    storyId: admission.storyId,
    capability: admission.capability,
    routeId: admission.routeId,
    routeVersion: admission.routeVersion,
    providerId: admission.providerId,
    modelId: admission.modelId,
    priceDigest: admission.priceDigest,
    scopeRevisions: admission.scopeRevisions,
    executionInvocationId: admission.executionInvocationId,
    capMicrousd: admission.capMicrousd,
    maxPhysicalDispatches: admission.maxPhysicalDispatches,
    expiresAt: admission.expiresAt,
  };
  const association = livePermissionAssociationOf(admission);
  if (association !== undefined) {
    payload.livePermissionId = association.livePermissionId;
    payload.livePermissionDigest = association.livePermissionDigest;
    payload.liveMissionKey = association.liveMissionKey;
  }
  return payload;
}

/** SHA-256 hex of the canonical admission facts (scripted history omits association). */
export function admissionDigest(admission: Admission): string {
  return canonicalDigest(admissionDigestPayload(admission));
}

/* ---------- Observations ---------- */

export const observationKindSchema = z.enum([
  'partial',
  'final_charge',
  'uncertain',
  'conflict',
  'known_noncharge',
  'verified_pre_send_abort',
  'release_reserved',
]);

const evidenceMeasurementSchema = z.discriminatedUnion('state', [
  z.strictObject({
    state: z.literal('known'),
    name: shortText,
    value: boundedText(64),
  }),
  z.strictObject({ state: z.literal('unavailable'), name: shortText }),
]);

const MAX_EVIDENCE_BYTES = 16 * 1024;

/** Correlation, attributable typed measurements and finality only; no payload or secret. */
export const evidenceSchema = z
  .strictObject({
    version: z.literal(1),
    operationId: uuidSchema,
    physicalDispatchKey: textId,
    logicalAttemptId: textId,
    executionInvocationId: uuidSchema,
    routeId: textId,
    issuer: textId,
    billingNamespace: textId,
    providerEffectId: textId.nullable(),
    amountLexeme: boundedText(64).nullable(),
    final: z.boolean(),
    measurements: boundedList(evidenceMeasurementSchema, 20),
    evidenceDigest: digestSchema,
  })
  .refine(
    (value) => utf8Length(canonicalJson(value)) <= MAX_EVIDENCE_BYTES,
    'evidence too large',
  );

export const observationSchema = z
  .strictObject({
    kind: observationKindSchema,
    evidence: evidenceSchema,
    actorId: textId,
    source: z.enum(['guard', 'operator', 'runtime']),
    observedAt: instant,
    requiresHold: z.boolean(),
    holdLaneRevision: positiveBigint.nullable(),
  })
  .refine(
    (value) => value.requiresHold === (value.holdLaneRevision !== null),
    'hold revision present iff hold required',
  );
export type Observation = z.infer<typeof observationSchema>;

/* ---------- Read-only inspection (the only public root surface) ---------- */

export const operationLocatorSchema = z.discriminatedUnion('by', [
  z.strictObject({ by: z.literal('id'), operationId: uuidSchema }),
  z.strictObject({
    by: z.literal('task'),
    taskNamespace: shortText,
    taskId: textId,
  }),
]);
export type OperationLocator = z.infer<typeof operationLocatorSchema>;

/** Trusted bound scope; every field must match the immutable operation exactly. */
export const readScopeSchema = z.strictObject({
  actorId: textId,
  accountId: uuidSchema,
  purpose: shortText,
});
export type ReadScope = z.infer<typeof readScopeSchema>;

/** Financial facts only; none of these is authority to send or deliver. */
export const financialDispositionSchema = z.enum([
  'pending',
  'uncertain',
  'settled',
  'held',
  'conflict',
  'commitUnknown',
  'definitelyUnsent',
  'denied',
]);
export type FinancialDisposition = z.infer<typeof financialDispositionSchema>;

const attemptInspectionSchema = z.strictObject({
  attemptId: uuidSchema,
  physicalDispatchKey: textId,
  ordinal: z.number().int().positive(),
  state: z.enum([
    'reserved',
    'dispatch_committed',
    'uncertain',
    'settled',
    'released',
  ]),
  reservedMicrousd: positiveBigint,
  disposition: financialDispositionSchema,
});

const totalsSchema = z.strictObject({
  settledMicrousd: nonNegativeBigint,
  pendingMicrousd: nonNegativeBigint,
  unreservedMicrousd: nonNegativeBigint,
  holdMicrousd: nonNegativeBigint,
});

export const operationInspectionSchema = z.strictObject({
  operationId: uuidSchema,
  taskNamespace: shortText,
  taskId: textId,
  closedToNew: z.boolean(),
  held: z.boolean(),
  totals: totalsSchema,
  disposition: financialDispositionSchema,
  attempts: boundedList(attemptInspectionSchema, 1000),
});
export type OperationInspection = z.infer<typeof operationInspectionSchema>;

/* ---------- Protected command unions (private; not root exports) ---------- */

const commandBase = {
  commandId: uuidSchema,
  operatorId: textId,
  reason: reasonText,
  evidenceDigest: digestSchema,
};

export const laneTransportSchema = z.enum(['scripted', 'live']);
export type LaneTransport = z.infer<typeof laneTransportSchema>;

export const routeApprovalSchema = z.strictObject({
  routeId: textId,
  routeVersion: textId,
  providerId: textId,
  modelId: textId,
  priceDigest: digestSchema.optional(),
});
export const routeApprovalsSchema = boundedList(routeApprovalSchema, 20);

export const adminCommandSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    ...commandBase,
    kind: z.literal('create_lane'),
    issuer: textId,
    billingNamespace: textId,
    transport: laneTransportSchema.optional(),
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('configure_lane'),
    laneId: uuidSchema,
    expectedRevision: positiveBigint,
    routeApprovals: routeApprovalsSchema,
    disable: z.boolean(),
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('create_account'),
    accountKey: textId,
    ownerUserId: textId,
    laneId: uuidSchema,
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('control_account'),
    accountId: uuidSchema,
    laneId: uuidSchema,
    expectedRevision: positiveBigint,
    enabled: z.boolean(),
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('publish_policy'),
    laneId: uuidSchema,
    scopeKind: scopeKindSchema,
    scopeKey: textId,
    expectedRevision: nonNegativeBigint,
    rules: policyRulesSchema,
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('reconcile_attempt'),
    laneId: uuidSchema,
    attemptId: uuidSchema,
    observation: observationSchema,
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('acknowledge_incident'),
    laneId: uuidSchema,
    attemptId: uuidSchema,
    incidentId: uuidSchema,
    expectedRevision: positiveBigint,
  }),
  z.strictObject({
    ...commandBase,
    kind: z.literal('resume_lane'),
    laneId: uuidSchema,
    expectedRevision: positiveBigint,
    transport: laneTransportSchema.optional(),
  }),
]);
export type AdminCommand = z.infer<typeof adminCommandSchema>;

/* ---------- Canonical form and digest ---------- */

/**
 * Deterministic JSON: object keys sorted recursively, arrays kept in order, bigint
 * as a decimal string, explicit null. Anything that could be coerced or lose
 * information (undefined, NaN, non-safe numbers, Date, functions) throws.
 */
export function canonicalJson(value: unknown): string {
  if (
    value === null ||
    typeof value === 'string' ||
    typeof value === 'boolean'
  ) {
    return JSON.stringify(value);
  }
  if (typeof value === 'bigint') {
    return JSON.stringify(value.toString());
  }
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError('Non-integer number is not canonical');
    }
    return String(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map(canonicalJson).join(',')}]`;
  }
  if (
    typeof value === 'object' &&
    Object.getPrototypeOf(value) === Object.prototype
  ) {
    // Built as text: assigning to an object would reorder integer-like keys.
    const members = Object.entries(value as Record<string, unknown>)
      .sort(([a], [b]) => {
        if (a === b) {
          return 0;
        }
        return a < b ? -1 : 1;
      })
      .map(([key, entry]) => {
        if (entry === undefined) {
          throw new TypeError('undefined is not canonical');
        }
        return `${JSON.stringify(key)}:${canonicalJson(entry)}`;
      });
    return `{${members.join(',')}}`;
  }
  throw new TypeError('Value is not canonical');
}

/** SHA-256 hex of the canonical UTF-8 form. */
export function canonicalDigest(value: unknown): string {
  return createHash('sha256')
    .update(canonicalJson(value), 'utf8')
    .digest('hex');
}
