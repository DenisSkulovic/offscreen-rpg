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

/** Live transport uses explicit spending permission on every funded admission. */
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
