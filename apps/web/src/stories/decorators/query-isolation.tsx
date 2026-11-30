import { useState } from 'react';
import type { Decorator } from '@storybook/nextjs-vite';
import { QueryClientProvider } from '@tanstack/react-query';
import { OwnerFenceContext, type OwnerRef } from '@/src/shared/api/web-owner';
import { makeBoundOwner, playerRef } from '@/src/test/web-owner-fixture';

/**
 * Each mounted story instance gets its own explicit synthetic owner (fence,
 * QueryClient bound to that fence, initial capture) from the shared fixture
 * factory. The ref is a synthetic fixture identity, never a production fallback.
 * Stories never share a private viewer cache.
 */
function IsolatedStoryOwner({
  owner,
  children,
}: {
  owner: OwnerRef;
  children: React.ReactNode;
}) {
  const [bound] = useState(() => makeBoundOwner(owner));
  return (
    <OwnerFenceContext.Provider value={bound.fence}>
      <QueryClientProvider client={bound.queryClient}>
        {children}
      </QueryClientProvider>
    </OwnerFenceContext.Provider>
  );
}

export const withIsolatedQueryClient: Decorator = (Story) => (
  <IsolatedStoryOwner owner={playerRef()}>
    <Story />
  </IsolatedStoryOwner>
);

/** Exported for Vitest negative proof that consecutive clients are distinct instances. */
export function allocateIsolatedQueryClients(count: number) {
  return allocateIsolatedOwners(count).map((bound) => bound.queryClient);
}

/** Independent fence + QueryClient + capture per instance; none shared. */
export function allocateIsolatedOwners(count: number, ref: OwnerRef = playerRef()) {
  return Array.from({ length: count }, () => makeBoundOwner(ref));
}
