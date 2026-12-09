import { eq } from 'drizzle-orm';
import type { FinanceLock } from '@offscreen/usage/composition';
import { usageOperation } from '@offscreen/usage/db';
import type { Tx } from '@offscreen/db';
import type {
  LivePermissionBinding,
  LocalLiveAuthority,
} from '../execution/local-live-funding.js';
import type { StoryPlayAuthorityDeps } from '../writing/usage.js';
import { refuse } from './refusals.js';

/** Configured writer transport is live for every phase on the route. */
export function isLiveTransport(deps: StoryPlayAuthorityDeps): boolean {
  return deps.policy.initialization.transport === 'live';
}

/** Legacy env mission spending permission is loaded for explicit mission caps only. */
export function isLiveAuthority(
  deps: StoryPlayAuthorityDeps,
): deps is StoryPlayAuthorityDeps & {
  readonly liveAuthority: LocalLiveAuthority;
} {
  return deps.liveAuthority !== undefined;
}

export function rootLivePermissionBinding(
  deps: StoryPlayAuthorityDeps & { readonly liveAuthority: LocalLiveAuthority },
  input: { readonly missionKey: string; readonly selectionDigest: string },
): LivePermissionBinding {
  if (!deps.liveAuthority.selectionDigestMatches(input.selectionDigest)) {
    return refuse('live_permission_mismatch');
  }
  return deps.liveAuthority.association(input.missionKey);
}

function associationStateOfOperationRow(
  row:
    | {
        readonly livePermissionId: string | null;
        readonly livePermissionDigest: string | null;
        readonly liveMissionKey: string | null;
      }
    | undefined,
): 'missing' | 'corrupt' | 'unbound' | LivePermissionBinding {
  if (row === undefined) {
    return 'missing';
  }
  const { livePermissionId, livePermissionDigest, liveMissionKey } = row;
  if (
    livePermissionId === null &&
    livePermissionDigest === null &&
    liveMissionKey === null
  ) {
    return 'unbound';
  }
  if (
    livePermissionId === null ||
    livePermissionDigest === null ||
    liveMissionKey === null
  ) {
    return 'corrupt';
  }
  return {
    livePermissionId,
    livePermissionDigest,
    liveMissionKey,
  };
}

/**
 * Opening advance binding from the initialization Usage row.
 * Database-sponsored authority passes no `authority`; mission-bound initialization then refuses.
 */
export async function liveOpeningPermissionFromInitialization(
  tx: Tx,
  fin: FinanceLock,
  usageOperationId: string,
  authority?: LocalLiveAuthority,
): Promise<LivePermissionBinding | undefined> {
  const [row] = await tx
    .select({
      livePermissionId: usageOperation.livePermissionId,
      livePermissionDigest: usageOperation.livePermissionDigest,
      liveMissionKey: usageOperation.liveMissionKey,
    })
    .from(usageOperation)
    .where(eq(usageOperation.id, usageOperationId));
  const state = associationStateOfOperationRow(row);
  if (state === 'missing' || state === 'corrupt') {
    return refuse('live_permission_missing');
  }
  const configuredPermission =
    authority?.authorization.spendingPermission !== undefined;
  if (state === 'unbound') {
    if (configuredPermission) {
      return refuse('live_permission_mismatch');
    }
    return undefined;
  }
  if (!configuredPermission || authority === undefined) {
    return refuse('live_permission_mismatch');
  }
  return liveBindingFromInitializationOperation(
    tx,
    fin,
    authority,
    usageOperationId,
  );
}

/** Replays the immutable association stored on the initialization Usage operation. */
export async function liveBindingFromInitializationOperation(
  tx: Tx,
  fin: FinanceLock,
  authority: LocalLiveAuthority,
  usageOperationId: string,
): Promise<LivePermissionBinding> {
  void fin;
  const [row] = await tx
    .select({
      livePermissionId: usageOperation.livePermissionId,
      livePermissionDigest: usageOperation.livePermissionDigest,
      liveMissionKey: usageOperation.liveMissionKey,
    })
    .from(usageOperation)
    .where(eq(usageOperation.id, usageOperationId));
  if (
    !row?.livePermissionId ||
    !row.livePermissionDigest ||
    !row.liveMissionKey
  ) {
    return refuse('live_permission_missing');
  }
  const binding: LivePermissionBinding = {
    livePermissionId: row.livePermissionId,
    livePermissionDigest: row.livePermissionDigest,
    liveMissionKey: row.liveMissionKey,
  };
  const expected = authority.association(binding.liveMissionKey);
  if (
    binding.livePermissionId !== expected.livePermissionId ||
    binding.livePermissionDigest !== expected.livePermissionDigest ||
    binding.livePermissionDigest !== authority.permissionDigest
  ) {
    return refuse('live_permission_mismatch');
  }
  return binding;
}
