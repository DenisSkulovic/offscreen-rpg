'use client';

import type { ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { clearStorySnapshotEpochs } from '@/src/shared/api/story-snapshot-write';
import { OwnerShell, type OwnerShellLogout } from './owner-page-boundary';

const LOGOUT_CHANNEL = 'offscreen-auth';

export function flushAuthenticatedQueryCachesLocally(queryClient: QueryClient) {
  queryClient.clear();
  clearStorySnapshotEpochs(queryClient);
}

export function clearAuthenticatedQueryCaches(queryClient: QueryClient) {
  flushAuthenticatedQueryCachesLocally(queryClient);
  if (typeof BroadcastChannel !== 'undefined') {
    new BroadcastChannel(LOGOUT_CHANNEL).postMessage({ type: 'logout' });
  }
}

const LOGOUT: OwnerShellLogout = {
  channel: LOGOUT_CHANNEL,
  type: 'logout',
  flush: flushAuthenticatedQueryCachesLocally,
};

/**
 * Player owner provider. The keyed child constructs the fence, QueryClient and
 * coordinator, so a different owner tag or viewer is a different fence/cache.
 */
export function AuthenticatedQueryProvider({
  viewerId,
  ownerTag,
  children,
}: {
  viewerId: string;
  ownerTag: string;
  children: ReactNode;
}) {
  return (
    <OwnerShell
      key={`player:${ownerTag}:${viewerId}`}
      purpose="player"
      tag={ownerTag}
      logout={LOGOUT}
    >
      {children}
    </OwnerShell>
  );
}

export { LOGOUT_CHANNEL };
