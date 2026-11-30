export type ProtectedTargetIdentity = Readonly<{
  databaseName: string;
  databaseOid: number;
  runtimeRole: 'if_e1_runtime';
  operatorRole: 'if_e1_operator';
  grantIssuerId: string;
  namespaceName: string;
  namespaceId: string;
}>;

export type MetricVectorV1 = Readonly<{
  requests: string;
  input_tokens: string;
  generated_tokens: string;
  microusd: string;
  background_jobs: string;
}>;

export type UsageClassificationV1 = Readonly<{
  capability: 'text.generate';
  route: string;
  model: string;
  provider: string;
  purpose: string;
  accountId: string;
  storyId: string | null;
}>;

export type NativeRunBinding = Readonly<{
  namespaceId: string;
  namespaceName: string;
  workflowId: string;
  runNativeId: string;
  workflowType: string;
  taskQueue: string;
}>;

export type NativeAttemptBinding = NativeRunBinding &
  Readonly<{
    activityId: string;
    nativeAttempt: number;
    activityType: string;
    isLocal: boolean;
    inWorkflow: boolean;
  }>;

export type OperationIntent = Readonly<{
  operationId: string;
  grantId: string;
  ownerId: string;
  accountId: string;
  runId: string;
  storyId: string | null;
  purpose: string;
  recipeId: string;
  routeId: string;
  deadlineMs: number;
  native: NativeRunBinding;
  admissionHash: string;
}>;

export type RouteAuthority = Readonly<{
  routeId: string;
  routeRevision: number;
  priceVersion: string;
  routeHash: string;
  executionPolicyDigest: string;
  sourceDigest: string;
  model: string;
  provider: string;
  issuer: string;
  perAttempt: MetricVectorV1;
  recipeEnvelopes: Readonly<{
    'direct.v1': MetricVectorV1;
    'read-then-result.v1': MetricVectorV1;
  }>;
  maxWireBytes: number;
  validUntilMs: number;
}>;

export type WireBinding = Readonly<{
  wireHash: string;
  wireBytes: number;
  phase: 'tool' | 'terminal';
  routeHash: string;
}>;

export type ReservedAttempt = Readonly<{
  operationId: string;
  attemptId: string;
  operationRevision: number;
  attemptRevision: number;
  native: NativeAttemptBinding;
  wire: WireBinding;
  ordinal: number;
}>;

export type ResolvedInvocation = Readonly<{
  operationId: string;
  revision: number;
  recipeId: string;
  sourceDigest: string;
  phase: 'tool' | 'terminal';
  byteLimit: number;
  deadlineMs: number;
  dbNowMs: number;
  priorToolCall: null | Readonly<{
    id: string;
    name: string;
    inputJson: string;
  }>;
  existingAttempt:
    | null
    | Readonly<{
        id: string;
        state: string;
        wire: WireBinding;
        ordinal: number;
        phase: 'tool' | 'terminal';
      }>;
}>;

export type KnownUsage = Readonly<{
  inputTokens: number;
  generatedTokens: number;
  totalTokens: number;
  reasoningTokens: number | null;
  cachedRead: number | null;
  cachedWrite: number | null;
  costLexeme: string;
  chargedMicrousd: string;
  calculatedMicrousd: string | null;
}>;

export type KnownFacts = KnownUsage &
  Readonly<{
    issuer: string;
    externalGenerationId: string;
    reportedModel: string;
    reportedProvider: string;
  }>;

export type PartialFacts = Readonly<{
  issuer: string | null;
  externalGenerationId: string | null;
  reportedModel: string | null;
  reportedProvider: string | null;
  inputTokens: number | null;
  generatedTokens: number | null;
  totalTokens: number | null;
  reasoningTokens: number | null;
  cachedRead: number | null;
  cachedWrite: number | null;
  costLexeme: string | null;
  chargedMicrousd: string | null;
  calculatedMicrousd: string | null;
}>;

export type StoredResult = Readonly<{
  phase: 'tool' | 'terminal';
  content:
    | ReadonlyArray<Readonly<{ type: 'text'; text: string }>>
    | ReadonlyArray<
        Readonly<{
          type: 'tool-call';
          toolCallId: string;
          toolName: 'read_source';
          input: string;
        }>
      >;
  finishReason: 'stop' | 'tool-calls';
  usage: KnownUsage;
}>;

export type ObservationEvidence = Readonly<{
  transport: 'completion' | 'lookup';
  wireHash: string;
  attemptId: string;
  observationDigest: string;
}>;

export type ProviderObservation =
  | Readonly<{
      kind: 'known-valid';
      facts: KnownFacts;
      result: StoredResult;
    }>
  | Readonly<{
      kind: 'known-invalid';
      facts: KnownFacts;
      code: string;
    }>
  | Readonly<{
      kind: 'unknown';
      issuer: string;
      externalGenerationId: string | null;
      partial: PartialFacts;
      code: string;
    }>;

export type CloseRequest = Readonly<{
  operationId: string;
  native: NativeRunBinding;
  accountId: string;
  runId: string;
  expectedRevision: number;
  reason: 'terminal' | 'deadline';
}>;

export type AdmissionEvidence = Readonly<{
  native: NativeRunBinding;
  operationId: string;
  ownerId: string;
  accountId: string;
  runId: string;
  storyId: string | null;
  purpose: string;
  recipeId: string;
  grantId: string;
  grantRevision: number;
  approvalHash: string;
  admissionHash: string;
  dispatchMode: 'unheld-guarded-fixture';
}>;

export type TerminalEvidence = Readonly<{
  native: NativeRunBinding;
  status:
    | 'completed'
    | 'failed'
    | 'cancelled'
    | 'terminated'
    | 'timed-out';
  observedAtMs: number;
  evidenceDigest: string;
}>;

export type LegacyFactEvidence = Readonly<{
  legacyAttemptId: string;
  originalRowDigest: string;
  classification: UsageClassificationV1;
  dispatchAtMs: number;
  actual: MetricVectorV1;
  provenanceDigest: string;
  issuer: string | null;
  externalGenerationId: string | null;
}>;

export type LegacyFactVerification =
  | Readonly<{ kind: 'proven-payable'; evidence: LegacyFactEvidence }>
  | Readonly<{ kind: 'proven-provider-free'; evidence: LegacyFactEvidence }>
  | Readonly<{ kind: 'unproved' }>;

export type FixtureActivation = Readonly<{
  runId: string;
  sourceSha: string;
  verifiedEvidenceDigest: string;
}>;

export type TrustedAuthorityRole = 'runtime' | 'operator';

export type TrustedAuthority = Readonly<{
  target: ProtectedTargetIdentity;
  role: TrustedAuthorityRole;
  route: RouteAuthority;
  fixtureActivation: FixtureActivation | null;
  verifyAdmission: (intent: OperationIntent) => Promise<AdmissionEvidence>;
  verifyTerminal: (
    binding: NativeRunBinding,
  ) => Promise<TerminalEvidence | null>;
  verifyLegacyFact: (
    evidence: LegacyFactEvidence,
  ) => Promise<LegacyFactVerification>;
}>;

export const CUSTODY_CODES = [
  'invalid-binding',
  'not-authorized',
  'mode-disabled',
  'stopped',
  'deadline',
  'authority-drift',
  'invalid-history',
  'insufficient-allowance',
  'conflict',
  'already-pending',
  'receipt-conflict',
  'invalid-receipt',
  'db-unavailable',
  'commit-unknown',
  'unresolved-liability',
  'not-terminal',
  'already-closed',
  'invalid-state',
] as const;

export type CustodyCode = (typeof CUSTODY_CODES)[number];

export type Result<T> =
  | Readonly<{ kind: 'ok'; value: T }>
  | Readonly<{ kind: 'refused'; code: CustodyCode }>
  | Readonly<{ kind: 'unknown'; code: CustodyCode }>;

export type RuntimeLockedMethod =
  | 'openOperation'
  | 'resolveInvocation'
  | 'reserveAttempt'
  | 'authorizeDispatch'
  | 'finishAttempt'
  | 'inspectOperation'
  | 'closeOperation';

export type OperatorLockedMethod =
  | 'inspectOperation'
  | 'publishScopeSnapshot'
  | 'bindGrant'
  | 'closeAbandonedOperation'
  | 'reconcileClaimedAttempt';

export type LockedMethod = RuntimeLockedMethod | OperatorLockedMethod;

export type LockedTransactionKind =
  | 'admission'
  | 'reserve'
  | 'dispatch'
  | 'inspection'
  | 'settlement'
  | 'close'
  | 'recovery';
