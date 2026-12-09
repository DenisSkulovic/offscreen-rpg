import { eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { publishPolicyInTransaction } from './admin.js';
import { policyDigest, ruleRemaining, type ScopeRef } from './budgets.js';
import {
  findOwnerAccounts,
  isAfter,
  isResumeRequired,
  pickAdministrativeLane,
  projectRule,
  type LaneTransport,
  readLaneHoldFacts,
  latestPolicy,
  sampleNow,
  toUtcIso,
  type Db,
  type Tx,
} from './db/queries.js';
import { usageAdminAction } from './db/tables.js';
import {
  adminCommandSchema,
  canonicalDigest,
  digestSchema,
  nonNegativeBigint,
  policyRulesSchema,
  type MoneyRule,
} from './schemas.js';
import {
  denied,
  Rollback,
  runTransaction,
  type CommitUnknown,
  type Conflict,
  type Refusal,
} from './settlement.js';

/*
 * The two things a local staff member may do with one user's money: look at the
 * account's Usage, and set its lifetime allowance. Server only. It runs under the
 * `game_admin_allowance` login, whose columns are listed in
 * infra/development/admin-allowance-grants.sql.
 */

export type { CommitUnknown, Conflict, Refusal };

const ALLOWANCE_RULE_KEY = 'sponsored-lifetime';
const RECEIPT_SOURCE = 'local-account-allowance-v1';
const MAX_GRANTS = 200;

/* ---------- Inputs ---------- */

const boundedText = (maxBytes: number) =>
  z
    .string()
    .refine(
      (value) =>
        value.length > 0 &&
        Buffer.byteLength(value, 'utf8') <= maxBytes &&
        !/\p{Cc}/u.test(value),
      `1..${maxBytes} UTF-8 bytes without control characters`,
    );
const userId = boundedText(256);
const lowercaseUuid = z
  .uuid()
  .refine((value) => value === value.toLowerCase(), 'lowercase UUID');
const environmentName = z.string().regex(/^offscreen-[0-9a-f]{16}$/);
/** The pipe matters: the shared schema alone throws on text like "1.5". */
const decimalText = z
  .string()
  .regex(/^(0|[1-9][0-9]*)$/)
  .pipe(nonNegativeBigint);

const grantSchema = z
  .strictObject({
    designationId: lowercaseUuid,
    actorUserId: userId,
    action: z.enum([
      'control.enter',
      'account.summary.read',
      'account.usage.read',
      'account.allowance.set',
    ]),
    resourceUserId: userId.nullable(),
    environment: environmentName,
    purpose: z.literal('local-development-administration'),
    expiresAt: z.iso.datetime(),
  })
  .refine(
    (grant) =>
      (grant.action === 'control.enter') === (grant.resourceUserId === null),
    'only control.enter has no resource user',
  );
export type AdministrationGrant = Readonly<z.infer<typeof grantSchema>>;

const isUnique = (values: readonly string[]) =>
  new Set(values).size === values.length;

const bindingSchema = z
  .strictObject({
    environment: environmentName,
    grants: z.array(grantSchema).max(MAX_GRANTS),
  })
  .refine(
    ({ environment, grants }) =>
      grants.every((grant) => grant.environment === environment),
    'grant for another environment',
  )
  .refine(
    ({ grants }) =>
      isUnique(
        grants.map((g) =>
          JSON.stringify([g.designationId, g.action, g.resourceUserId]),
        ),
      ) &&
      isUnique(
        grants.map((g) =>
          JSON.stringify([g.actorUserId, g.action, g.resourceUserId]),
        ),
      ),
    'duplicate grant',
  );

const readRequestSchema = z.strictObject({
  actorId: userId,
  targetUserId: userId,
});
export type ReadAccountUsageRequest = z.infer<typeof readRequestSchema>;

const setRequestSchema = z.strictObject({
  actorId: userId,
  targetUserId: userId,
  accountId: lowercaseUuid,
  commandId: lowercaseUuid,
  expectedRevision: decimalText,
  limitMicrousd: decimalText,
  reason: boundedText(1024).refine((value) => value.trim() !== '', 'blank'),
  auditId: lowercaseUuid,
});
export type SetAccountAllowanceRequest = z.infer<typeof setRequestSchema>;

/* ---------- Results ---------- */

/** Amounts are exact decimal strings. `remaining` is negative when over the cap. */
export interface RuleUsage {
  readonly key: string;
  readonly window: MoneyRule['window'];
  readonly selector?: NonNullable<MoneyRule['selector']>;
  readonly limitMicrousd: string;
  readonly settledMicrousd: string;
  readonly heldMicrousd: string;
  readonly remainingMicrousd: string;
}

export type PolicyUsage =
  | { readonly status: 'missing' }
  | {
      readonly status: 'effective';
      readonly revision: string;
      readonly rules: readonly RuleUsage[];
    };

export type AdministrativeContext =
  | { readonly status: 'missing' | 'ambiguous' }
  | {
      readonly status: 'present';
      readonly mode: 'disabled' | 'synthetic_only' | 'live_enabled';
      readonly revision: string;
      readonly unresolvedEffect: boolean;
      readonly unacknowledgedHold: boolean;
      readonly resumeRequired: boolean;
    };

export type AccountUsage =
  | {
      readonly status: 'missingAccount' | 'ambiguousAccount';
      readonly observedAt: string;
    }
  | {
      readonly status: 'account';
      readonly accountId: string;
      readonly enabled: boolean;
      readonly accountRevision: string;
      readonly observedAt: string;
      readonly accountPolicy: PolicyUsage;
      readonly platformPolicy: PolicyUsage;
      readonly allowance:
        | { readonly status: 'missing' }
        | {
            readonly status: 'effective';
            readonly limitMicrousd: string;
            readonly revision: string;
          };
      /** Everything this account has spent and holds, across all stories. */
      readonly lifetimeUsage: {
        readonly settledMicrousd: string;
        readonly heldMicrousd: string;
      };
      readonly administrativeContext: AdministrativeContext;
      /** Transport selected for accounting projections (live when present). */
      readonly transport: LaneTransport | 'unknown';
      readonly funding: 'unknown';
    };

export type ReadAccountUsageResult =
  | AccountUsage
  | Refusal
  /** The read failed, timed out or found a stored policy it cannot trust. */
  | { readonly status: 'unavailable' };

export interface AllowanceReceipt {
  readonly status: 'applied' | 'sameCommand';
  readonly actionId: string;
  readonly resultRevision: string;
}

/**
 * `denied` reasons: invalid_input, not_authorized, account_missing,
 * account_ambiguous, account_mismatch, lane_missing, lane_ambiguous,
 * policy_integrity, revision_mismatch, allowance_rule_incompatible,
 * rule_limit_reached, revision_exhausted, mandatory_rule_missing,
 * transaction_failed. After `commitUnknown` resend the identical request.
 */
export type SetAccountAllowanceResult =
  AllowanceReceipt | Refusal | Conflict | CommitUnknown;

/* ---------- Shared reads ---------- */

function refuse(reason: string): never {
  throw new Rollback(denied(reason));
}

const setTransactionTimeout = (tx: Tx) =>
  tx.execute(sql`set local transaction_timeout = '5s'`);

/** The latest rules, only if they parse and match the digest stored with them. */
async function readTrustedPolicy(tx: Tx, laneId: string, scope: ScopeRef) {
  const row = await latestPolicy(tx, laneId, scope);
  if (row === undefined) {
    return { status: 'missing' } as const;
  }
  const rules = policyRulesSchema.safeParse(row.rules);
  if (
    !rules.success ||
    policyDigest(scope.kind, scope.key, row.revision, rules.data) !== row.digest
  ) {
    return { status: 'untrusted' } as const;
  }
  return {
    status: 'trusted',
    revision: row.revision,
    rules: rules.data,
  } as const;
}

const isPlainLifetime = (rule: MoneyRule) =>
  rule.window.kind === 'lifetime' && rule.selector === undefined;

/* ---------- Read ---------- */

async function projectPolicy(
  tx: Tx,
  laneId: string,
  scope: ScopeRef,
  now: string,
  transport: LaneTransport,
): Promise<PolicyUsage> {
  const policy = await readTrustedPolicy(tx, laneId, scope);
  if (policy.status === 'missing') {
    return { status: 'missing' };
  }
  if (policy.status === 'untrusted') {
    throw new Error('Untrusted stored policy');
  }
  const rules: RuleUsage[] = [];
  for (const rule of policy.rules) {
    const { settledInWindow, held } = await projectRule(
      tx,
      rule,
      scope,
      now,
      transport,
    );
    const remaining = ruleRemaining({
      scope,
      key: rule.key,
      limitMicrousd: BigInt(rule.limitMicrousd),
      settledInWindow,
      held,
    });
    rules.push({
      key: rule.key,
      window: rule.window,
      ...(rule.selector === undefined ? {} : { selector: rule.selector }),
      limitMicrousd: rule.limitMicrousd,
      settledMicrousd: settledInWindow.toString(),
      heldMicrousd: held.toString(),
      remainingMicrousd: remaining.toString(),
    });
  }
  return { status: 'effective', revision: policy.revision.toString(), rules };
}

async function readLifetimeUsage(
  tx: Tx,
  scope: ScopeRef,
  now: string,
  transport: LaneTransport,
  allowanceRule: RuleUsage | undefined,
) {
  if (allowanceRule !== undefined) {
    const { settledMicrousd, heldMicrousd } = allowanceRule;
    return { settledMicrousd, heldMicrousd };
  }
  // No allowance rule yet: project the same unfiltered lifetime sum without one.
  const { settledInWindow, held } = await projectRule(
    tx,
    {
      key: ALLOWANCE_RULE_KEY,
      limitMicrousd: '0',
      window: { kind: 'lifetime' },
    },
    scope,
    now,
    transport,
  );
  return {
    settledMicrousd: settledInWindow.toString(),
    heldMicrousd: held.toString(),
  };
}

async function readLaneContext(tx: Tx): Promise<{
  administrativeContext: AdministrativeContext;
  laneId?: string;
  transport: LaneTransport | 'unknown';
}> {
  const picked = await pickAdministrativeLane(tx);
  if (picked.status === 'missing') {
    return {
      administrativeContext: { status: 'missing' },
      transport: 'unknown',
    };
  }
  if (picked.status === 'ambiguous_same_transport') {
    return {
      administrativeContext: { status: 'ambiguous' },
      transport: 'unknown',
    };
  }
  const { lane } = picked;
  const holds = await readLaneHoldFacts(tx, lane.id);
  return {
    administrativeContext: {
      status: 'present',
      // Both columns are constrained to these values by the table's CHECKs.
      mode: lane.mode as 'disabled' | 'synthetic_only' | 'live_enabled',
      revision: lane.revision.toString(),
      unresolvedEffect: holds.unresolvedEffect,
      unacknowledgedHold: holds.unacknowledgedHold,
      resumeRequired: isResumeRequired(
        lane.lastResumeRevision,
        holds.maxHoldRevision,
      ),
    },
    laneId: lane.id,
    transport: picked.transport,
  };
}

async function readUsageSnapshot(
  tx: Tx,
  targetUserId: string,
  now: string,
): Promise<AccountUsage> {
  const observedAt = await toUtcIso(tx, now);
  const accounts = await findOwnerAccounts(tx, targetUserId);
  const [account] = accounts;
  if (account === undefined) {
    return { status: 'missingAccount', observedAt };
  }
  if (accounts.length > 1) {
    return { status: 'ambiguousAccount', observedAt };
  }

  const scope: ScopeRef = { kind: 'account', key: account.id };
  const laneContext = await readLaneContext(tx);
  const projectionTransport =
    laneContext.transport === 'unknown' ? undefined : laneContext.transport;
  const { laneId } = laneContext;
  if (projectionTransport === undefined || laneId === undefined) {
    return {
      status: 'account',
      accountId: account.id,
      enabled: account.enabled,
      accountRevision: account.revision.toString(),
      observedAt,
      accountPolicy: { status: 'missing' },
      platformPolicy: { status: 'missing' },
      allowance: { status: 'missing' },
      lifetimeUsage: { settledMicrousd: '0', heldMicrousd: '0' },
      administrativeContext: laneContext.administrativeContext,
      transport: 'unknown',
      funding: 'unknown',
    };
  }
  const accountPolicy = await projectPolicy(
    tx,
    laneId,
    scope,
    now,
    projectionTransport,
  );
  const platformPolicy = await projectPolicy(
    tx,
    laneId,
    { kind: 'platform', key: 'platform' },
    now,
    projectionTransport,
  );
  const allowanceRule =
    accountPolicy.status === 'effective'
      ? accountPolicy.rules.find((rule) => rule.key === ALLOWANCE_RULE_KEY)
      : undefined;
  if (allowanceRule !== undefined && !isPlainLifetime(allowanceRule)) {
    throw new Error('Unsupported stored allowance rule');
  }
  return {
    status: 'account',
    accountId: account.id,
    enabled: account.enabled,
    accountRevision: account.revision.toString(),
    observedAt,
    accountPolicy,
    platformPolicy,
    allowance:
      accountPolicy.status === 'effective' && allowanceRule !== undefined
        ? {
            status: 'effective',
            limitMicrousd: allowanceRule.limitMicrousd,
            revision: accountPolicy.revision,
          }
        : { status: 'missing' },
    lifetimeUsage: await readLifetimeUsage(
      tx,
      scope,
      now,
      projectionTransport,
      allowanceRule,
    ),
    administrativeContext: laneContext.administrativeContext,
    transport: laneContext.transport,
    funding: 'unknown',
  };
}

/* ---------- Receipt replay ---------- */

const receiptEvidenceSchema = z.strictObject({
  source: z.literal(RECEIPT_SOURCE),
  requestDigest: digestSchema,
  designationId: lowercaseUuid,
  auditId: lowercaseUuid,
  environment: environmentName,
});

/** Ties the receipt to the Admin audit row and designation of the original write. */
const receiptEvidenceDigest = ({
  requestDigest,
  designationId,
  auditId,
  environment,
}: Omit<z.infer<typeof receiptEvidenceSchema>, 'source'>) =>
  canonicalDigest({
    version: 1,
    requestDigest,
    designationId,
    auditId,
    environment,
  });

async function findReceipt(tx: Tx, commandId: string) {
  const [row] = await tx
    .select({
      id: usageAdminAction.id,
      kind: usageAdminAction.kind,
      operatorId: usageAdminAction.operatorId,
      laneId: usageAdminAction.laneId,
      accountId: usageAdminAction.accountId,
      scopeKind: usageAdminAction.scopeKind,
      scopeKey: usageAdminAction.scopeKey,
      expectedRevision: usageAdminAction.expectedRevision,
      resultRevision: usageAdminAction.resultRevision,
      commandDigest: usageAdminAction.commandDigest,
      evidenceDigest: usageAdminAction.evidenceDigest,
      resolutionEvidence: usageAdminAction.resolutionEvidence,
    })
    .from(usageAdminAction)
    .where(eq(usageAdminAction.id, commandId));
  return row;
}

/** The stored receipt answers this request only if every recorded fact matches. */
function replayReceipt(
  receipt: NonNullable<Awaited<ReturnType<typeof findReceipt>>>,
  request: SetAccountAllowanceRequest,
  requestDigest: string,
): AllowanceReceipt {
  const evidence = receiptEvidenceSchema.safeParse(receipt.resolutionEvidence);
  if (
    !evidence.success ||
    evidence.data.requestDigest !== requestDigest ||
    receipt.evidenceDigest !== receiptEvidenceDigest(evidence.data) ||
    !digestSchema.safeParse(receipt.commandDigest).success ||
    !lowercaseUuid.safeParse(receipt.laneId).success ||
    receipt.kind !== 'publish_policy' ||
    receipt.operatorId !== request.actorId ||
    receipt.scopeKind !== 'account' ||
    receipt.scopeKey !== request.accountId ||
    receipt.accountId !== request.accountId ||
    receipt.expectedRevision !== BigInt(request.expectedRevision) ||
    receipt.resultRevision === null
  ) {
    throw new Rollback({ status: 'conflict' });
  }
  return {
    status: 'sameCommand',
    actionId: receipt.id,
    resultRevision: receipt.resultRevision.toString(),
  };
}

/* ---------- Write ---------- */

/** The next ordered rule list, or undefined if the existing key means something else. */
function withAllowance(
  rules: readonly MoneyRule[],
  limitMicrousd: string,
): MoneyRule[] | undefined {
  const existing = rules.find((rule) => rule.key === ALLOWANCE_RULE_KEY);
  if (existing === undefined) {
    return [
      ...rules,
      {
        key: ALLOWANCE_RULE_KEY,
        limitMicrousd,
        window: { kind: 'lifetime' },
      },
    ];
  }
  if (!isPlainLifetime(existing)) {
    return undefined;
  }
  return rules.map((rule) =>
    rule === existing ? { ...rule, limitMicrousd } : rule,
  );
}

/**
 * Bind the dedicated database and the trusted grants once. Throws on a malformed
 * grant list. `db` must be the allowance login on the same primary as gameplay.
 */
export function createAccountAdministration(
  db: Db,
  binding: {
    readonly environment: string;
    readonly grants: readonly AdministrationGrant[];
  },
  /** Told about unexpected database or data failures, which the results do not describe. */
  reportFailure: (step: string, error: unknown) => void = () => {},
) {
  const { environment, grants: parsed } = bindingSchema.parse(binding);
  const grants: readonly AdministrationGrant[] = Object.freeze(
    parsed.map((grant) => Object.freeze(grant)),
  );

  /**
   * The exact action grant, if it and the actor's shell grant are both unexpired
   * at database time `now`. Expiry equal to `now` is expired.
   */
  async function currentGrant(
    tx: Tx,
    now: string,
    action: 'account.usage.read' | 'account.allowance.set',
    { actorId, targetUserId }: ReadAccountUsageRequest,
  ): Promise<AdministrationGrant | undefined> {
    const find = (
      wanted: AdministrationGrant['action'],
      resourceUserId: string | null,
    ) =>
      grants.find(
        (grant) =>
          grant.actorUserId === actorId &&
          grant.action === wanted &&
          grant.resourceUserId === resourceUserId,
      );
    const shell = find('control.enter', null);
    const exact = find(action, targetUserId);
    if (shell === undefined || exact === undefined) {
      return undefined;
    }
    for (const grant of [shell, exact]) {
      if (!(await isAfter(tx, grant.expiresAt, now))) {
        return undefined;
      }
    }
    return exact;
  }

  return Object.freeze({
    /** One consistent snapshot; takes no finance lock and writes nothing. */
    async readAccountUsage(
      input: ReadAccountUsageRequest,
    ): Promise<ReadAccountUsageResult> {
      const request = readRequestSchema.safeParse(input);
      if (!request.success) {
        return denied('invalid_input');
      }
      try {
        return await db.transaction(
          async (tx): Promise<ReadAccountUsageResult> => {
            await setTransactionTimeout(tx);
            const now = await sampleNow(tx);
            const grant = await currentGrant(
              tx,
              now,
              'account.usage.read',
              request.data,
            );
            if (grant === undefined) {
              return denied('not_authorized');
            }
            return readUsageSnapshot(tx, request.data.targetUserId, now);
          },
          { isolationLevel: 'repeatable read', accessMode: 'read only' },
        );
      } catch (error) {
        reportFailure('usage-read', error);
        // Nothing was written, and partial totals must never be shown.
        return { status: 'unavailable' };
      }
    },

    /** Publish the account's lifetime allowance as an absolute amount. */
    async setAccountAllowance(
      input: SetAccountAllowanceRequest,
    ): Promise<SetAccountAllowanceResult> {
      const parsedRequest = setRequestSchema.safeParse(input);
      if (!parsedRequest.success) {
        return denied('invalid_input');
      }
      const request = parsedRequest.data;
      const { auditId, ...intent } = request;
      const requestDigest = canonicalDigest({ version: 1, ...intent });

      const publish = async (tx: Tx) => {
        await setTransactionTimeout(tx);
        const now = await sampleNow(tx);
        const authorize = async (at: string) =>
          (await currentGrant(tx, at, 'account.allowance.set', request)) ??
          refuse('not_authorized');
        await authorize(now);

        const accounts = await findOwnerAccounts(tx, request.targetUserId);
        const [account] = accounts;
        if (account === undefined) {
          refuse('account_missing');
        }
        if (accounts.length > 1) {
          refuse('account_ambiguous');
        }
        if (account.id !== request.accountId) {
          refuse('account_mismatch');
        }

        // Replay comes before anything that may have changed since the first try.
        const receipt = await findReceipt(tx, request.commandId);
        if (receipt !== undefined) {
          return replayReceipt(receipt, request, requestDigest);
        }

        // The lane only satisfies the receipt's lane column; disabled or held is fine.
        const picked = await pickAdministrativeLane(tx);
        if (picked.status === 'missing') {
          refuse('lane_missing');
        }
        if (picked.status === 'ambiguous_same_transport') {
          refuse('lane_ambiguous');
        }
        const lane = picked.lane;

        const latest = await readTrustedPolicy(tx, lane.id, {
          kind: 'account',
          key: account.id,
        });
        if (latest.status === 'untrusted') {
          refuse('policy_integrity');
        }
        const revisionNow = latest.status === 'trusted' ? latest.revision : 0n;
        if (revisionNow !== BigInt(request.expectedRevision)) {
          refuse('revision_mismatch');
        }
        const rules = withAllowance(
          latest.status === 'trusted' ? latest.rules : [],
          request.limitMicrousd,
        );
        if (rules === undefined) {
          refuse('allowance_rule_incompatible');
        }

        // Check expiry again against a fresh clock, right before writing.
        const writeTime = await sampleNow(tx);
        const { designationId } = await authorize(writeTime);
        const evidence = {
          requestDigest,
          designationId,
          auditId,
          environment,
        };
        const command = adminCommandSchema.safeParse({
          kind: 'publish_policy',
          commandId: request.commandId,
          operatorId: request.actorId,
          reason: request.reason,
          evidenceDigest: receiptEvidenceDigest(evidence),
          laneId: lane.id,
          scopeKind: 'account',
          scopeKey: account.id,
          expectedRevision: request.expectedRevision,
          rules,
        });
        // Every other field is already validated: only the rule count can fail.
        if (!command.success || command.data.kind !== 'publish_policy') {
          refuse('rule_limit_reached');
        }
        const revision = await publishPolicyInTransaction(tx, {
          command: command.data,
          latest: latest.status === 'trusted' ? latest : undefined,
          accountId: account.id,
          resolutionEvidence: { source: RECEIPT_SOURCE, ...evidence },
          now: writeTime,
        });
        return {
          status: 'applied' as const,
          actionId: request.commandId,
          resultRevision: revision.toString(),
        };
      };

      return runTransaction<AllowanceReceipt>(db, async (tx) => {
        try {
          return await publish(tx);
        } catch (error) {
          if (!(error instanceof Rollback)) {
            reportFailure('allowance-write', error);
          }
          throw error;
        }
      });
    },
  });
}

export type AccountAdministration = ReturnType<
  typeof createAccountAdministration
>;
