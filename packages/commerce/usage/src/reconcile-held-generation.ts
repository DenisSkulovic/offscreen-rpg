// Protected operator reconciliation for a held live attempt with qualified supplier metadata.
import { createHash, randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { findLane, findOperationById, type Db } from './db/queries.js';
import { usageAttempt } from './db/tables.js';
import {
  executeAdminCommand,
  type OperatorAuthority,
  type AdminResult,
} from './admin.js';
import {
  adminCommandSchema,
  canonicalDigest,
  type Observation,
} from './schemas.js';
import { storedCorrelation } from './settlement.js';

export const STORY_DISPOSITION_AFTER_RECONCILE =
  'Initialization was not promoted and live retry is unsupported: reconcile money only. The story remains held at its last initialization checkpoint without a new writer run, publication, or automatic resume.' as const;

export interface QualifiedSupplierCharge {
  readonly generationId: string;
  readonly amountLexeme: string;
  readonly inputTokens: number;
  readonly outputTokens: number;
}

export interface ReconcileAttemptTarget {
  readonly attemptId: string;
  readonly laneId: string;
  readonly operationId: string;
  readonly accountId: string;
  readonly beneficiaryUserId: string;
  readonly storyId: string | null;
  readonly providerEffectId: string | null;
  readonly attemptState: string;
  readonly modelId: string;
  readonly providerId: string;
  readonly routeId: string;
  readonly routeVersion: string;
}

export interface PreparedReconcileCommand {
  readonly target: ReconcileAttemptTarget;
  readonly supplier: QualifiedSupplierCharge;
  readonly storyDisposition: string;
  readonly command: ReturnType<typeof adminCommandSchema.parse>;
  readonly commandDigest: string;
}

export function manifestAuthorityFor(
  command: PreparedReconcileCommand['command'],
): OperatorAuthority {
  const digest = canonicalDigest(command);
  return {
    async authorize(_tx, request) {
      return request.commandDigest === digest &&
        request.commandId === command.commandId
        ? { ok: true }
        : { ok: false };
    },
  };
}

export function commandEvidenceDigest(commandId: string): string {
  return createHash('sha256')
    .update(`reconcile-held-generation:${commandId}`, 'utf8')
    .digest('hex');
}

function observationForOperatorFinalCharge(
  correlation: ReturnType<typeof storedCorrelation>,
  supplier: QualifiedSupplierCharge,
  operatorId: string,
): Observation {
  const evidenceBody = {
    version: 1 as const,
    operationId: correlation.operationId,
    physicalDispatchKey: correlation.physicalDispatchKey,
    logicalAttemptId: correlation.logicalAttemptId,
    executionInvocationId: correlation.executionInvocationId,
    routeId: correlation.routeId,
    issuer: correlation.issuer,
    billingNamespace: correlation.billingNamespace,
    providerEffectId: supplier.generationId,
    amountLexeme: supplier.amountLexeme,
    final: true,
    measurements: [
      {
        state: 'known' as const,
        name: 'input_tokens',
        value: String(supplier.inputTokens),
      },
      {
        state: 'known' as const,
        name: 'output_tokens',
        value: String(supplier.outputTokens),
      },
    ],
  };
  const evidence = {
    ...evidenceBody,
    evidenceDigest: canonicalDigest(evidenceBody),
  };
  return {
    kind: 'final_charge',
    evidence,
    actorId: operatorId,
    source: 'operator',
    observedAt: new Date().toISOString(),
    requiresHold: false,
    holdLaneRevision: null,
  };
}

export async function loadReconcileTargetByProviderEffect(
  db: Db,
  providerEffectId: string,
): Promise<ReconcileAttemptTarget | undefined> {
  const { rows } = await db.execute<{
    attempt_id: string;
    lane_id: string;
    operation_id: string;
    account_id: string;
    beneficiary_user_id: string;
    story_id: string | null;
    provider_effect_id: string | null;
    attempt_state: string;
    model_id: string;
    provider_id: string;
    route_id: string;
    route_version: string;
  }>(sql`
    select a.id as attempt_id, a.lane_id, a.operation_id, o.account_id,
           o.beneficiary_user_id, o.story_id, a.provider_effect_id, a.state as attempt_state,
           o.model_id, o.provider_id, o.route_id, o.route_version
      from usage_attempt a
      join usage_operation o on o.id = a.operation_id
     where a.provider_effect_id = ${providerEffectId}
     order by a.created_at desc
     limit 2`);
  const [row] = rows;
  if (rows.length !== 1 || row === undefined) {
    return undefined;
  }
  return {
    attemptId: row.attempt_id,
    laneId: row.lane_id,
    operationId: row.operation_id,
    accountId: row.account_id,
    beneficiaryUserId: row.beneficiary_user_id,
    storyId: row.story_id,
    providerEffectId: row.provider_effect_id,
    attemptState: row.attempt_state,
    modelId: row.model_id,
    providerId: row.provider_id,
    routeId: row.route_id,
    routeVersion: row.route_version,
  };
}

export async function prepareReconcileHeldGeneration(
  db: Db,
  input: {
    readonly supplier: QualifiedSupplierCharge;
    readonly target: ReconcileAttemptTarget;
    readonly operatorId: string;
    readonly reason: string;
    readonly commandId?: string;
  },
): Promise<PreparedReconcileCommand> {
  if (input.supplier.generationId !== input.target.providerEffectId) {
    throw new Error(
      'supplier generation id does not match attempt provider effect',
    );
  }
  const [attempt] = await db
    .select()
    .from(usageAttempt)
    .where(eq(usageAttempt.id, input.target.attemptId));
  if (attempt === undefined) {
    throw new Error('attempt is missing');
  }
  const correlation = await db.transaction(async (tx) => {
    const operation = await findOperationById(tx, attempt.operationId);
    const lane = await findLane(tx, attempt.laneId);
    if (operation === undefined || lane === undefined) {
      throw new Error('attempt context is incomplete');
    }
    return storedCorrelation(operation, lane, attempt);
  });
  const commandId = input.commandId ?? randomUUID();
  const command = adminCommandSchema.parse({
    kind: 'reconcile_attempt',
    commandId,
    operatorId: input.operatorId,
    reason: input.reason,
    evidenceDigest: commandEvidenceDigest(commandId),
    laneId: input.target.laneId,
    attemptId: input.target.attemptId,
    observation: observationForOperatorFinalCharge(
      correlation,
      input.supplier,
      input.operatorId,
    ),
  });
  return {
    target: input.target,
    supplier: input.supplier,
    storyDisposition: STORY_DISPOSITION_AFTER_RECONCILE,
    command,
    commandDigest: canonicalDigest(command),
  };
}

export async function executePreparedReconcile(
  db: Db,
  prepared: PreparedReconcileCommand,
): Promise<AdminResult> {
  return executeAdminCommand(
    db,
    manifestAuthorityFor(prepared.command),
    prepared.command,
  );
}
