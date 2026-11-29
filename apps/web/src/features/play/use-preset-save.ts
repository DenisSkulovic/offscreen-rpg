'use client';

import { useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import type { CreativeSettings } from '@offscreen/story-interface/campaign';
import { queryKeys } from '@/src/shared/api/query-keys';
import {
  storytellerPresetSchema,
  type StorytellerPreset,
} from '@/src/shared/api/settings-query';
import { submitStoryJson } from '@/src/lib/story-transport';
import {
  assertCurrentOwner,
  useWebOwnerFence,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';

export type FrozenPresetSave = {
  id: string;
  body: { name: string; creative: CreativeSettings };
};

type PresetAttempt = { frozen: FrozenPresetSave; capture: OwnerCapture };

export type PresetSaveResult =
  | { kind: 'saved'; preset: StorytellerPreset }
  | { kind: 'unauthorized' }
  | { kind: 'unavailable' };

async function putPresetFrozen(
  frozen: FrozenPresetSave,
  capture: OwnerCapture,
  signal?: AbortSignal,
): Promise<PresetSaveResult> {
  const response = await submitStoryJson(capture, {
    url: `/stories/presets/${frozen.id}`,
    body: frozen.body,
    ...(signal ? { signal } : {}),
  });
  assertCurrentOwner(capture);
  if (response.status === 401) {
    return { kind: 'unauthorized' };
  }
  if (!response.ok) {
    return { kind: 'unavailable' };
  }
  const preset = storytellerPresetSchema.parse(await response.json());
  assertCurrentOwner(capture);
  return { kind: 'saved', preset };
}

/** Immutable private-preset save; retries reuse the frozen UUID/body. */
export function usePresetSave(viewerId: string) {
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const frozenRef = useRef<FrozenPresetSave | null>(null);
  const [needsRetry, setNeedsRetry] = useState(false);
  const [message, setMessage] = useState('');

  const mutation = useMutation({
    mutationKey: ['viewer', viewerId, 'preset-save'],
    networkMode: 'always',
    retry: 0,
    mutationFn: (attempt: PresetAttempt) =>
      putPresetFrozen(attempt.frozen, attempt.capture),
    onSuccess: (result, attempt) => {
      if (!fence.isCurrent(attempt.capture)) {
        return;
      }
      if (result.kind === 'saved') {
        frozenRef.current = null;
        setNeedsRetry(false);
        setMessage('Private preset saved.');
        void queryClient.invalidateQueries({
          queryKey: queryKeys.presets(viewerId),
        });
        return;
      }
      if (result.kind === 'unauthorized') {
        frozenRef.current = null;
        setNeedsRetry(false);
        setMessage('Sign in again, then retry.');
        return;
      }
      setNeedsRetry(true);
      setMessage(
        'Could not confirm preset save. The next save retries the same captured values.',
      );
    },
    onError: (_error, attempt) => {
      if (!fence.isCurrent(attempt.capture)) {
        return;
      }
      setNeedsRetry(true);
      setMessage(
        'Could not confirm preset save. The next save retries the same captured values.',
      );
    },
  });

  function save(args: { name: string; creative: CreativeSettings }) {
    if (mutation.isPending) {
      return;
    }
    // Captured synchronously before any await; bound to this attempt.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    frozenRef.current ??= {
      id: crypto.randomUUID(),
      body: { name: args.name, creative: args.creative },
    };
    setNeedsRetry(false);
    setMessage('');
    mutation.mutate({ frozen: frozenRef.current, capture });
  }

  function retry() {
    if (!frozenRef.current || mutation.isPending) {
      return;
    }
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    setMessage('');
    mutation.mutate({ frozen: frozenRef.current, capture });
  }

  return {
    save,
    retry,
    busy: mutation.isPending,
    canRetry: needsRetry && frozenRef.current != null,
    message,
    frozenId: frozenRef.current?.id ?? null,
  };
}
