import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  draftSchema,
  type Draft,
  type DraftContent,
} from '@offscreen/story-interface/drafts';
import { queryKeys } from '@/src/shared/api/query-keys';
import {
  assertClientCapture,
  assertCurrentOwner,
  useWebOwnerFence,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import { webFetch } from '@/src/shared/api/web-transport';

export type FrozenDraftSave = {
  draftId: string;
  expectedRevision: number;
  content: DraftContent;
};

export type DraftSaveResult =
  | { kind: 'saved'; draft: Draft }
  | { kind: 'conflict' }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable' };

export async function saveDraftFrozen(
  capture: OwnerCapture,
  frozen: FrozenDraftSave,
  signal?: AbortSignal,
): Promise<DraftSaveResult> {
  const response = await webFetch(capture, `/drafts/${frozen.draftId}`, {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      ...frozen.content,
      expectedRevision: frozen.expectedRevision,
    }),
    timeoutMs: 15_000,
    ...(signal ? { signal } : {}),
  });
  if (response.status === 409) {
    assertCurrentOwner(capture);
    return { kind: 'conflict' };
  }
  if (response.status === 401) {
    assertCurrentOwner(capture);
    return { kind: 'unauthorized' };
  }
  if (!response.ok) {
    assertCurrentOwner(capture);
    return { kind: 'unavailable' };
  }
  const draft = draftSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return { kind: 'saved', draft };
}

type DraftSaveEnvelope = { capture: OwnerCapture; frozen: FrozenDraftSave };

export function useDraftSave(viewerId: string) {
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const mutation = useMutation({
    mutationFn: ({ capture, frozen }: DraftSaveEnvelope) =>
      saveDraftFrozen(capture, frozen),
    retry: 0,
    networkMode: 'always' as const,
    onSuccess: (result, { capture, frozen }) => {
      if (result.kind !== 'saved') {
        return;
      }
      // Stale owner or foreign client: no cache write, no invalidation.
      try {
        assertClientCapture(queryClient, capture);
      } catch {
        return;
      }
      queryClient.setQueryData(
        queryKeys.draft(viewerId, frozen.draftId),
        result.draft,
      );
      void queryClient.invalidateQueries({
        queryKey: queryKeys.draftsList(viewerId),
      });
    },
  });
  // Capture the initiating owner synchronously at the explicit save action.
  async function mutateAsync(frozen: FrozenDraftSave) {
    const capture = fence.capture();
    return mutation.mutateAsync({ capture, frozen });
  }
  return { ...mutation, mutateAsync };
}
