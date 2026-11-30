'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  storyLaunchRequestSchema,
  storyLaunchStatusSchema,
  type StoryLaunchRequest,
  type StoryLaunchStatus,
} from '@offscreen/story-interface/story-launch';
import {
  clearLaunchPointer,
  hashStoryLaunchRequest,
  loadLaunchPointer,
  saveLaunchPointer,
  type LaunchPointer,
} from '@/src/shared/api/story-launch-intent-store';
import { useWebOwner, type OwnerCapture } from '@/src/shared/api/web-owner';
import { webFetch } from '@/src/shared/api/web-transport';

const POLL_MS = 2000;
const NEEDS_INPUT_404 =
  'This launch was not submitted. Enter the prompt again. Nothing was started.';

export type StoryLaunchPhase =
  | { kind: 'idle' }
  | { kind: 'needs-input'; message: string }
  | { kind: 'submitting'; operationId: string }
  | { kind: 'polling'; status: StoryLaunchStatus }
  | { kind: 'attention'; status: StoryLaunchStatus }
  | { kind: 'ready'; status: StoryLaunchStatus; href: string }
  | { kind: 'rejected'; message: string };

function freezeLaunchRequest(request: StoryLaunchRequest): string {
  return JSON.stringify(request);
}

function isPollingState(state: StoryLaunchStatus['state']): boolean {
  return state === 'pending' || state === 'preparing' || state === 'composing';
}

type PutResult =
  | { outcome: 'status'; status: StoryLaunchStatus }
  | { outcome: 'unauthorized' }
  | { outcome: 'recover' };

type GetResult =
  | { outcome: 'status'; status: StoryLaunchStatus }
  | { outcome: 'not_found' }
  | { outcome: 'malformed' }
  | { outcome: 'unauthorized' };

// Helpers have no effects; callers re-check the capture after every await.
async function putLaunch(
  capture: OwnerCapture,
  operationId: string,
  frozenBody: string,
): Promise<PutResult> {
  try {
    const response = await webFetch(capture, `/stories/launch/${operationId}`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: frozenBody,
    });
    if (response.status === 401) {
      return { outcome: 'unauthorized' };
    }
    if (response.status === 202) {
      return { outcome: 'recover' };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return { outcome: 'recover' };
    }
    const parsed = storyLaunchStatusSchema.safeParse(json);
    if (parsed.success) {
      return { outcome: 'status', status: parsed.data };
    }
    return { outcome: 'recover' };
  } catch {
    return { outcome: 'recover' };
  }
}

async function getLaunchStatus(
  capture: OwnerCapture,
  operationId: string,
): Promise<GetResult> {
  try {
    const response = await webFetch(capture, `/stories/launch/${operationId}`);
    if (response.status === 401) {
      return { outcome: 'unauthorized' };
    }
    if (response.status === 404) {
      return { outcome: 'not_found' };
    }
    let json: unknown;
    try {
      json = await response.json();
    } catch {
      return { outcome: 'malformed' };
    }
    const parsed = storyLaunchStatusSchema.safeParse(json);
    if (!parsed.success) {
      return { outcome: 'malformed' };
    }
    return { outcome: 'status', status: parsed.data };
  } catch {
    return { outcome: 'malformed' };
  }
}

export function useStoryLaunch(viewerId: string) {
  const { fence, state: ownerState, activation } = useWebOwner();
  const [phase, setPhase] = useState<StoryLaunchPhase>({ kind: 'idle' });
  const phaseRef = useRef<StoryLaunchPhase>(phase);
  phaseRef.current = phase;
  const requestRef = useRef<StoryLaunchRequest | null>(null);

  // Explicit user action on the mounted owner; an inactive owner dispatches nothing.
  const tryCapture = useCallback((): OwnerCapture | null => {
    try {
      return fence.capture();
    } catch {
      return null;
    }
  }, [fence]);

  const applyStatus = useCallback(
    (capture: OwnerCapture, status: StoryLaunchStatus) => {
      if (!fence.isCurrent(capture)) {
        return;
      }
      const state = status.state;
      if (isPollingState(state)) {
        setPhase({ kind: 'polling', status });
        return;
      }
      if (state === 'held' || state === 'failed' || state === 'uncertain') {
        setPhase({ kind: 'attention', status });
        return;
      }
      if (state === 'ready') {
        const href = `/play/${status.storyId}`;
        setPhase({ kind: 'ready', status, href });
        window.location.assign(href);
      }
    },
    [fence],
  );

  const handleGetResult = useCallback(
    (capture: OwnerCapture, result: GetResult, pointer: LaunchPointer) => {
      if (!fence.isCurrent(capture)) {
        return;
      }
      if (result.outcome === 'status') {
        applyStatus(capture, result.status);
        return;
      }
      if (result.outcome === 'not_found') {
        requestRef.current = null;
        // Exact compare-remove: a replacement pointer is never deleted.
        clearLaunchPointer(capture, pointer);
        setPhase({ kind: 'needs-input', message: NEEDS_INPUT_404 });
        return;
      }
      if (result.outcome === 'unauthorized') {
        setPhase({
          kind: 'rejected',
          message: 'Sign in again, then retry.',
        });
        return;
      }
      setPhase({
        kind: 'rejected',
        message: 'The server status could not be read.',
      });
    },
    [applyStatus, fence],
  );

  const refreshWith = useCallback(
    async (capture: OwnerCapture) => {
      if (!fence.isCurrent(capture)) {
        return;
      }
      const pointer = await loadLaunchPointer(capture, viewerId).catch(
        () => null,
      );
      if (!fence.isCurrent(capture)) {
        return;
      }
      if (!pointer) {
        setPhase({
          kind: 'needs-input',
          message: 'No launch in progress. Enter a prompt to begin.',
        });
        return;
      }
      const result = await getLaunchStatus(capture, pointer.operationId);
      handleGetResult(capture, result, pointer);
    },
    [fence, handleGetResult, viewerId],
  );

  // Explicit refresh: a fresh capture from the user action, never from an old closure.
  const refreshStatus = useCallback(async () => {
    const capture = tryCapture();
    if (!capture) {
      return;
    }
    await refreshWith(capture);
  }, [refreshWith, tryCapture]);

  const beginLaunch = useCallback(
    async (input: {
      prompt: string;
      preset?: { presetId: string; presetRootHash: string };
      hints?: {
        storytellerProfile?: string;
        worldInvention?: 'original' | 'source-bound';
      };
    }) => {
      const currentPhase = phaseRef.current;
      if (
        currentPhase.kind === 'submitting' ||
        currentPhase.kind === 'polling'
      ) {
        return;
      }
      // Capture before the first await (the digest).
      const capture = tryCapture();
      if (!capture) {
        return;
      }

      const operationId = crypto.randomUUID();
      const trimmed = input.prompt.trim();

      let source: StoryLaunchRequest['source'];
      if (input.preset) {
        const base = {
          kind: 'preset' as const,
          presetId: input.preset.presetId,
          presetRootHash: input.preset.presetRootHash,
        };
        source =
          trimmed.length > 0 ? { ...base, customPrompt: input.prompt } : base;
      } else {
        source = { kind: 'prompt', prompt: input.prompt };
      }

      const parsed = storyLaunchRequestSchema.safeParse({
        operationId,
        source,
        hints: input.hints,
      });
      if (!parsed.success) {
        const issues = parsed.error.issues;
        const message =
          issues.some((i) => i.code === 'too_big') ||
          input.prompt.length > 24000
            ? 'The prompt is too long.'
            : 'Enter a prompt before launching.';
        setPhase({ kind: 'rejected', message });
        return;
      }

      // Reserve the frozen operation id and body before any async work.
      const frozenBody = freezeLaunchRequest(parsed.data);
      requestRef.current = parsed.data;
      const requestHash = await hashStoryLaunchRequest(parsed.data);
      // Delayed digest after owner change: no pointer, no dispatch, no state.
      if (!fence.isCurrent(capture)) {
        return;
      }
      const pointer: LaunchPointer = {
        version: 1,
        viewerId,
        operationId,
        requestHash,
        createdAt: Date.now(),
      };
      saveLaunchPointer(capture, pointer);

      setPhase({ kind: 'submitting', operationId });

      const putResult = await putLaunch(capture, operationId, frozenBody);
      if (!fence.isCurrent(capture)) {
        return;
      }
      if (putResult.outcome === 'unauthorized') {
        setPhase({
          kind: 'rejected',
          message: 'Sign in again, then retry.',
        });
        return;
      }
      if (putResult.outcome === 'status') {
        applyStatus(capture, putResult.status);
        return;
      }

      // Lost or ambiguous PUT: one GET, never a second PUT.
      const getResult = await getLaunchStatus(capture, operationId);
      handleGetResult(capture, getResult, pointer);
    },
    [applyStatus, fence, handleGetResult, tryCapture, viewerId],
  );

  // Mount/resume recovery: receipt GET only, one capture per effect, never a PUT.
  useEffect(() => {
    if (ownerState !== 'active') {
      return;
    }
    const capture = tryCapture();
    if (!capture) {
      return;
    }
    let cancelled = false;
    void (async () => {
      const pointer = await loadLaunchPointer(capture, viewerId).catch(
        () => null,
      );
      if (cancelled || !pointer || !fence.isCurrent(capture)) {
        return;
      }
      const result = await getLaunchStatus(capture, pointer.operationId);
      if (cancelled) {
        return;
      }
      handleGetResult(capture, result, pointer);
    })();
    return () => {
      cancelled = true;
    };
    // `activation` restarts recovery after a same-owner resume.
  }, [fence, ownerState, activation, handleGetResult, tryCapture, viewerId]);

  useEffect(() => {
    if (phase.kind !== 'polling' || ownerState !== 'active') {
      return;
    }
    // One capture for this polling run; ticks never obtain a new one.
    const capture = tryCapture();
    if (!capture) {
      return;
    }
    let cancelled = false;

    function tick() {
      if (cancelled || document.visibilityState === 'hidden') {
        return;
      }
      void refreshWith(capture!);
    }

    const intervalId = window.setInterval(tick, POLL_MS);

    function onVisibility() {
      if (document.visibilityState === 'visible' && !cancelled) {
        void refreshWith(capture!);
      }
    }
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      cancelled = true;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [phase.kind, ownerState, activation, refreshWith, tryCapture]);

  return {
    phase,
    beginLaunch,
    refreshStatus,
  };
}
