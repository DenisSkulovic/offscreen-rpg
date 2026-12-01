'use client';

import { useEffect, useRef, useState } from 'react';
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
  WebOwnerInactive,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';
import {
  assertAdmission,
  assertResourceGate,
  type PlayAdmission,
} from '@/src/shared/api/resource-read-authority';

export type FrozenPresetSave = {
  id: string;
  body: { name: string; creative: CreativeSettings };
};

type PresetAttempt = {
  frozen: FrozenPresetSave;
  capture: OwnerCapture;
  /** Exact initiating admission; absent for the account-only (owner-only) path. */
  admission: PlayAdmission | undefined;
  /** Mount generation that created the attempt; cleanup invalidates it. */
  mount: object;
};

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
export function usePresetSave(viewerId: string, admission?: PlayAdmission) {
  const queryClient = useQueryClient();
  const fence = useWebOwnerFence();
  const frozenRef = useRef<FrozenPresetSave | null>(null);
  /** Synchronous exclusion authority, held through every async continuation. */
  const attemptRef = useRef<PresetAttempt | null>(null);
  /** Mounted-controller lifetime generation; null while unmounted. */
  const mountRef = useRef<object | null>(null);
  useEffect(() => {
    const generation = {};
    mountRef.current = generation;
    return () => {
      if (mountRef.current === generation) {
        mountRef.current = null;
      }
      attemptRef.current = null;
      frozenRef.current = null;
    };
  }, [viewerId]);
  const [needsRetry, setNeedsRetry] = useState(false);
  const [message, setMessage] = useState('');

  const mine = (attempt: PresetAttempt) =>
    mountRef.current === attempt.mount &&
    attemptRef.current === attempt &&
    frozenRef.current === attempt.frozen &&
    fence.isCurrent(attempt.capture);
  const admitted = (gate: PlayAdmission | undefined) => {
    if (!gate) return true;
    try {
      assertAdmission(queryClient, gate);
      return true;
    } catch {
      return false;
    }
  };
  const originalOpen = (gate: PlayAdmission | undefined) => {
    if (!gate) return true;
    if (!gate.root) return false;
    try {
      assertResourceGate(queryClient, gate.root);
      return true;
    } catch {
      return false;
    }
  };

  const { mutateAsync, isPending } = useMutation({
    mutationKey: ['viewer', viewerId, 'preset-save'],
    networkMode: 'always',
    retry: 0,
    mutationFn: (attempt: PresetAttempt) => {
      // Immediately before the actual transport.
      if (!mine(attempt) || !admitted(attempt.admission)) {
        throw new WebOwnerInactive('Preset admission is closed');
      }
      return putPresetFrozen(attempt.frozen, attempt.capture);
    },
    onSuccess: (result, attempt) => {
      if (!mine(attempt)) {
        return;
      }
      if (!originalOpen(attempt.admission)) {
        // Refused completion: keep the frozen request, no invalidate or feedback.
        setNeedsRetry(true);
        return;
      }
      if (result.kind === 'saved') {
        if (result.preset.id !== attempt.frozen.id) {
          // Wrong identity is never success: keep the frozen state.
          setNeedsRetry(true);
          setMessage(
            'Could not confirm preset save. The next save retries the same captured values.',
          );
          return;
        }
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
      if (!mine(attempt)) {
        return;
      }
      setNeedsRetry(true);
      if (originalOpen(attempt.admission) && admitted(attempt.admission)) {
        setMessage(
          'Could not confirm preset save. The next save retries the same captured values.',
        );
      }
    },
  });

  function dispatch(
    frozen: FrozenPresetSave,
    capture: OwnerCapture,
    mount: object,
  ) {
    const attempt: PresetAttempt = { frozen, capture, admission, mount };
    attemptRef.current = attempt;
    setNeedsRetry(false);
    setMessage('');
    void mutateAsync(attempt)
      .catch(() => {})
      .finally(() => {
        if (attemptRef.current === attempt) {
          attemptRef.current = null;
        }
      });
  }

  function save(args: { name: string; creative: CreativeSettings }) {
    const mount = mountRef.current;
    if (!mount || attemptRef.current || !admitted(admission)) {
      return;
    }
    // Captured synchronously before any await; bound to this attempt.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    // An unresolved frozen request retries its own captured body, never a changed form.
    frozenRef.current ??= {
      id: crypto.randomUUID(),
      body: { name: args.name, creative: args.creative },
    };
    dispatch(frozenRef.current, capture, mount);
  }

  function retry() {
    const mount = mountRef.current;
    if (!mount || !frozenRef.current || attemptRef.current || !admitted(admission)) {
      return;
    }
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    dispatch(frozenRef.current, capture, mount);
  }

  return {
    save,
    retry,
    busy: isPending,
    canRetry: needsRetry && frozenRef.current != null,
    message,
    frozenId: frozenRef.current?.id ?? null,
  };
}
