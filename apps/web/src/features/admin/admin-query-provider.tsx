'use client';

import type { ReactNode } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import {
  OwnerShell,
  type OwnerShellLogout,
} from '@/src/features/session/owner-page-boundary';

const ADMIN_LOGOUT_CHANNEL = 'offscreen-admin-auth';

export function flushAdminQueryCachesLocally(queryClient: QueryClient) {
  queryClient.clear();
}

export function clearAdminQueryCaches(queryClient: QueryClient) {
  flushAdminQueryCachesLocally(queryClient);
  if (typeof BroadcastChannel !== 'undefined') {
    new BroadcastChannel(ADMIN_LOGOUT_CHANNEL).postMessage({ type: 'admin-exit' });
  }
}

const ADMIN_LOGOUT: OwnerShellLogout = {
  channel: ADMIN_LOGOUT_CHANNEL,
  type: 'admin-exit',
  flush: flushAdminQueryCachesLocally,
};

/**
 * Isolated staff owner provider, keyed by staff owner tag (plus principal and
 * epoch) so a different actor/revocation cannot reuse a hydrated private cache.
 * Staff pages do observational checks only, never a native renewal.
 */
export function AdminQueryProvider({
  staffPrincipalId,
  accessEpoch,
  ownerTag,
  children,
}: {
  staffPrincipalId: string;
  accessEpoch: number;
  ownerTag: string;
  children: ReactNode;
}) {
  return (
    <OwnerShell
      key={`staff:${ownerTag}:${staffPrincipalId}:${accessEpoch}`}
      purpose="staff"
      tag={ownerTag}
      logout={ADMIN_LOGOUT}
    >
      {children}
    </OwnerShell>
  );
}

export { ADMIN_LOGOUT_CHANNEL };
