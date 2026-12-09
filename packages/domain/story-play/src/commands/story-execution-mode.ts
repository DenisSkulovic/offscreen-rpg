import { and, asc, eq, sql } from 'drizzle-orm';
import { usageLane, usageOperation } from '@offscreen/usage/db';
import type { Db, Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayCommand,
} from '../db/tables/index.js';
import {
  executionModeSchema,
  type ExecutionMode,
} from '../schemas/selection.js';
import type { JsonValue } from './intent.js';

export type StoryExecutionModeRead =
  | { readonly ok: true; readonly mode: ExecutionMode }
  | { readonly ok: false; readonly reason: string };

const refused = (reason: string): StoryExecutionModeRead => ({
  ok: false,
  reason,
});

function modeFromLaunchIntent(intent: string): ExecutionMode | undefined {
  let value: unknown;
  try {
    value = JSON.parse(intent);
  } catch {
    return undefined;
  }
  if (typeof value !== 'object' || value === null) {
    return undefined;
  }
  const selection = (value as { selection?: JsonValue }).selection;
  if (typeof selection !== 'object' || selection === null) {
    return undefined;
  }
  const parsed = executionModeSchema.safeParse(
    (selection as { executionMode?: unknown }).executionMode,
  );
  return parsed.success ? parsed.data : undefined;
}

type FundedEvidence = {
  readonly transport: ExecutionMode;
  readonly routeId: string;
  readonly routeVersion: string;
  readonly priceDigest: string;
};

async function firstFundedOperation(
  tx: Tx,
  storyId: string,
): Promise<FundedEvidence | undefined> {
  const [row] = await tx
    .select({
      transport: usageLane.transport,
      routeId: usageOperation.routeId,
      routeVersion: usageOperation.routeVersion,
      priceDigest: usageOperation.priceDigest,
    })
    .from(storyPlayAttempt)
    .innerJoin(
      storyPlayAdmission,
      eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
    )
    .innerJoin(
      usageOperation,
      eq(usageOperation.id, storyPlayAttempt.usageOperationId),
    )
    .innerJoin(usageLane, eq(usageLane.id, usageOperation.laneId))
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        sql`${storyPlayAttempt.usageOperationId} is not null`,
      ),
    )
    .orderBy(asc(storyPlayAdmission.baseSequence), asc(storyPlayAttempt.ordinal))
    .limit(1);
  if (!row) {
    return undefined;
  }
  const transport = executionModeSchema.safeParse(row.transport);
  if (!transport.success) {
    return undefined;
  }
  return {
    transport: transport.data,
    routeId: row.routeId,
    routeVersion: row.routeVersion,
    priceDigest: row.priceDigest,
  };
}

async function rootLaunchIntent(
  tx: Tx,
  storyId: string,
): Promise<{ readonly intent: string; readonly purpose: string } | undefined> {
  const [row] = await tx
    .select({
      intent: storyPlayCommand.intent,
      purpose: storyPlayAdmission.purpose,
    })
    .from(storyPlayAdmission)
    .innerJoin(
      storyPlayCommand,
      and(
        eq(storyPlayCommand.admissionId, storyPlayAdmission.id),
        eq(storyPlayCommand.kind, 'launch'),
      ),
    )
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        eq(storyPlayAdmission.baseSequence, 0),
      ),
    )
    .limit(1);
  return row;
}

/**
 * The persisted execution mode from the base-sequence-zero launch and its Usage evidence.
 * Legacy stories without the field derive from the first funded operation.
 */
export async function readStoryExecutionMode(
  tx: Tx,
  storyId: string,
): Promise<StoryExecutionModeRead> {
  const launch = await rootLaunchIntent(tx, storyId);
  if (!launch) {
    return refused('launch_missing');
  }
  const pinned = modeFromLaunchIntent(launch.intent);
  const funded = await firstFundedOperation(tx, storyId);
  if (pinned !== undefined) {
    if (funded !== undefined && funded.transport !== pinned) {
      return refused('execution_mode_contradiction');
    }
    return { ok: true, mode: pinned };
  }
  if (funded !== undefined) {
    return { ok: true, mode: funded.transport };
  }
  if (launch.purpose === 'prepared-opening') {
    return { ok: true, mode: 'scripted' };
  }
  return refused('execution_mode_unknown');
}

/** Route identity recorded on the first funded Usage operation. */
export async function readStoryRouteIdentity(
  tx: Tx,
  storyId: string,
): Promise<
  | {
      readonly mode: ExecutionMode;
      readonly routeId: string;
      readonly routeVersion: string;
      readonly priceDigest: string;
    }
  | undefined
> {
  const mode = await readStoryExecutionMode(tx, storyId);
  if (!mode.ok) {
    return undefined;
  }
  const funded = await firstFundedOperation(tx, storyId);
  if (!funded) {
    return undefined;
  }
  if (funded.transport !== mode.mode) {
    return undefined;
  }
  return { mode: mode.mode, ...funded };
}

export async function readOperationTransport(
  db: Db | Tx,
  operationId: string,
): Promise<ExecutionMode | undefined> {
  const [row] = await db
    .select({ transport: usageLane.transport })
    .from(usageOperation)
    .innerJoin(usageLane, eq(usageLane.id, usageOperation.laneId))
    .where(eq(usageOperation.id, operationId));
  if (!row) {
    return undefined;
  }
  const parsed = executionModeSchema.safeParse(row.transport);
  return parsed.success ? parsed.data : undefined;
}

export async function readOperationRouteIdentity(
  db: Db | Tx,
  operationId: string,
): Promise<
  | {
      readonly transport: ExecutionMode;
      readonly routeId: string;
      readonly routeVersion: string;
      readonly priceDigest: string;
    }
  | undefined
> {
  const [row] = await db
    .select({
      transport: usageLane.transport,
      routeId: usageOperation.routeId,
      routeVersion: usageOperation.routeVersion,
      priceDigest: usageOperation.priceDigest,
    })
    .from(usageOperation)
    .innerJoin(usageLane, eq(usageLane.id, usageOperation.laneId))
    .where(eq(usageOperation.id, operationId));
  if (!row) {
    return undefined;
  }
  const transport = executionModeSchema.safeParse(row.transport);
  if (!transport.success) {
    return undefined;
  }
  return {
    transport: transport.data,
    routeId: row.routeId,
    routeVersion: row.routeVersion,
    priceDigest: row.priceDigest,
  };
}

/** Confirms the Usage row matches the configured policy for the story mode. */
export function routeIdentityMatchesPolicy(
  identity: {
    readonly routeId: string;
    readonly routeVersion: string;
    readonly priceDigest: string;
  },
  policy: {
    readonly routeId: string;
    readonly routeVersion: string;
    readonly priceDigest: string;
  },
): boolean {
  return (
    identity.routeId === policy.routeId &&
    identity.routeVersion === policy.routeVersion &&
    identity.priceDigest === policy.priceDigest
  );
}