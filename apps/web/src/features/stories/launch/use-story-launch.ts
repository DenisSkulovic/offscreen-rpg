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
  readLaunchSlot,
  reserveLaunchPointer,
  type LaunchPointer,
} from '@/src/shared/api/story-launch-intent-store';
import { useWebOwner, type OwnerCapture } from '@/src/shared/api/web-owner';
import { webFetch } from '@/src/shared/api/web-transport';

const POLL_MS = 2000;
const LEGACY_REASON = 'legacy_opening_prompt_unsupported';
export const LEGACY_PROMPT_MESSAGE =
  'This prompt cannot be started with the current opening format. Nothing was started. Shorten it to a single short paragraph and try again.';
const UNCONFIRMED_MESSAGE =
  'The server has not confirmed this launch. It may still be recorded, so starting another is locked. Check again.';
const UNRESOLVED_MESSAGE =
  'The launch status could not be confirmed. Starting another is locked. Check again.';
const STORAGE_MESSAGE =
  'Launch protection is unavailable in this browser session. Check again before starting.';

export type StoryLaunchPhase =
  | { kind: 'checking' }
  | { kind: 'idle' }
  | { kind: 'needs-input'; message: string }
  | { kind: 'submitting'; operationId: string }
  | { kind: 'polling'; status: StoryLaunchStatus }
  | { kind: 'attention'; status: StoryLaunchStatus }
  | { kind: 'ready'; status: StoryLaunchStatus; href: string }
  | { kind: 'opened' }
  | { kind: 'refused'; message: string }
  | { kind: 'unconfirmed'; message: string }
  | { kind: 'unresolved'; message: string }
  | { kind: 'rejected'; message: string };

type Flight = { gen: number };

function freezeLaunchRequest(request: StoryLaunchRequest): string {
  return JSON.stringify(request);
}

function isPollingState(state: StoryLaunchStatus['state']): boolean {
  return state === 'pending' || state === 'preparing' || state === 'composing';
}

/** Exact operation id; request hash must match when the pointer carries one. */
function matchesPointer(
  status: StoryLaunchStatus,
  pointer: LaunchPointer,
): boolean {
  return (
    status.operationId === pointer.operationId &&
    (pointer.requestHash === undefined ||
      status.requestHash === pointer.requestHash)
  );
}

type PutResult =
  | { outcome: 'status'; status: StoryLaunchStatus }
  | { outcome: 'unauthorized' }
  | { outcome: 'legacy' }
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
    if (response.status === 400) {
      const body = json as { reason?: unknown } | null;
      return body && body.reason === LEGACY_REASON
        ? { outcome: 'legacy' }
        : { outcome: 'recover' };
    }
    if (response.status !== 200) {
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
    if (response.status !== 200) {
      return { outcome: 'malformed' };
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
  const [phase, setPhaseState] = useState<StoryLaunchPhase>({
    kind: 'checking',
  });
  const [checking, setChecking] = useState(false);
  // Synchronous authority; always set together with React state, never from render.
  const phaseRef = useRef<StoryLaunchPhase>({ kind: 'checking' });
  const pointerRef = useRef<LaunchPointer | null>(null);
  const genRef = useRef(0);
  const flightRef = useRef<Flight | null>(null);

  const setPhase = useCallback((next: StoryLaunchPhase) => {
    phaseRef.current = next;
    setPhaseState(next);
  }, []);

  // Explicit user action on the mounted owner; an inactive owner dispatches nothing.
  const tryCapture = useCallback((): OwnerCapture | null => {
    try {
      return fence.capture();
    } catch {
      return null;
    }
  }, [fence]);

  const isLive = useCallback(
    (capture: OwnerCapture, flight: Flight) =>
      genRef.current === flight.gen &&
      flightRef.current === flight &&
      fence.isCurrent(capture),
    [fence],
  );

  const release = useCallback((flight: Flight) => {
    if (flightRef.current === flight) {
      flightRef.current = null;
      setChecking(false);
    }
  }, []);

  const applyStatus = useCallback(
    (status: StoryLaunchStatus, pointer: LaunchPointer) => {
      if (!matchesPointer(status, pointer)) {
        setPhase({ kind: 'unresolved', message: UNRESOLVED_MESSAGE });
        return;
      }
      if (isPollingState(status.state)) {
        setPhase({ kind: 'polling', status });
      } else if (status.state === 'ready') {
        setPhase({
          kind: 'ready',
          status,
          href: `/play/${status.storyId}`,
        });
      } else {
        setPhase({ kind: 'attention', status });
      }
    },
    [setPhase],
  );

  const applyGet = useCallback(
    (
      result: GetResult,
      pointer: LaunchPointer,
      refusal: boolean,
    ) => {
      if (result.outcome === 'status') {
        applyStatus(result.status, pointer);
      } else if (refusal) {
        setPhase({ kind: 'refused', message: LEGACY_PROMPT_MESSAGE });
      } else if (result.outcome === 'not_found') {
        setPhase({ kind: 'unconfirmed', message: UNCONFIRMED_MESSAGE });
      } else if (result.outcome === 'unauthorized') {
        setPhase({
          kind: 'unresolved',
          message: 'Sign in again, then check the launch.',
        });
      } else {
        setPhase({ kind: 'unresolved', message: UNRESOLVED_MESSAGE });
      }
    },
    [applyStatus, setPhase],
  );

  // One slot-check/status flight; the pointer is read from storage, never recreated.
  const runCheck = useCallback(async () => {
    const capture = tryCapture();
    if (!capture || flightRef.current) {
      return;
    }
    const flight: Flight = { gen: genRef.current };
    flightRef.current = flight;
    setChecking(true);
    try {
      let slot;
      try {
        slot = readLaunchSlot(capture, viewerId);
      } catch {
        return;
      }
      if (slot.kind === 'unavailable') {
        pointerRef.current = null;
        setPhase({ kind: 'unresolved', message: STORAGE_MESSAGE });
        return;
      }
      if (slot.kind !== 'present') {
        // Absent, or expired/invalid (reserve compare-removes those exactly).
        pointerRef.current = null;
        setPhase({ kind: 'idle' });
        return;
      }
      const pointer = slot.pointer;
      pointerRef.current = pointer;
      const result = await getLaunchStatus(capture, pointer.operationId);
      if (!isLive(capture, flight)) {
        return;
      }
      applyGet(result, pointer, false);
    } finally {
      release(flight);
    }
  }, [applyGet, isLive, release, setPhase, tryCapture, viewerId]);

  const refreshStatus = useCallback(async () => {
    if (phaseRef.current.kind === 'submitting') {
      return;
    }
    await runCheck();
  }, [runCheck]);

  const canSubmit =
    ownerState === 'active' &&
    (phase.kind === 'idle' ||
      phase.kind === 'needs-input' ||
      phase.kind === 'rejected');

  const beginLaunch = useCallback(
    async (input: {
      prompt: string;
      preset?: { presetId: string; presetRootHash: string };
      hints?: {
        storytellerProfile?: string;
        worldInvention?: 'original' | 'source-bound';
      };
    }) => {
      // Synchronous admission, shared by custom and preset, before any await.
      const before = phaseRef.current;
      if (
        flightRef.current ||
        !(
          before.kind === 'idle' ||
          before.kind === 'needs-input' ||
          before.kind === 'rejected'
        )
      ) {
        return;
      }
      const capture = tryCapture();
      if (!capture) {
        return;
      }
      const flight: Flight = { gen: genRef.current };
      flightRef.current = flight;
      const operationId = crypto.randomUUID();
      setPhase({ kind: 'submitting', operationId });
      const restore = (next: StoryLaunchPhase) => {
        if (isLive(capture, flight)) {
          setPhase(next);
        }
        release(flight);
      };

      try {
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
          const tooBig =
            parsed.error.issues.some((i) => i.code === 'too_big') ||
            input.prompt.length > 24000;
          restore({
            kind: 'rejected',
            message: tooBig
              ? 'The prompt is too long.'
              : 'Enter a prompt before launching.',
          });
          return;
        }

        // One frozen body and hash for the single operation.
        const frozenBody = freezeLaunchRequest(parsed.data);
        let requestHash: string;
        try {
          requestHash = await hashStoryLaunchRequest(parsed.data);
        } catch {
          restore({
            kind: 'rejected',
            message: 'The launch could not be prepared. Nothing was started.',
          });
          return;
        }
        if (!isLive(capture, flight)) {
          return;
        }
        const pointer: LaunchPointer = {
          version: 1,
          viewerId,
          operationId,
          requestHash,
          createdAt: Date.now(),
        };
        let reserved = false;
        try {
          reserved = reserveLaunchPointer(capture, viewerId, pointer);
        } catch {
          reserved = false;
        }
        if (!reserved) {
          pointerRef.current = null;
          restore({ kind: 'unresolved', message: STORAGE_MESSAGE });
          return;
        }
        pointerRef.current = pointer;

        const putResult = await putLaunch(capture, operationId, frozenBody);
        if (!isLive(capture, flight)) {
          return;
        }
        if (putResult.outcome === 'status') {
          applyStatus(putResult.status, pointer);
          return;
        }
        if (putResult.outcome === 'unauthorized') {
          setPhase({
            kind: 'unresolved',
            message: 'Sign in again, then check the launch.',
          });
          return;
        }

        // Lost, ambiguous or refused PUT: one GET, never a second PUT.
        const getResult = await getLaunchStatus(capture, operationId);
        if (!isLive(capture, flight)) {
          return;
        }
        applyGet(getResult, pointer, putResult.outcome === 'legacy');
      } finally {
        release(flight);
      }
    },
    [applyGet, applyStatus, isLive, release, setPhase, tryCapture, viewerId],
  );

  /** Compare-remove the pointer for the exact current ready state. */
  const removeReadyPointer = useCallback((): boolean => {
    const current = phaseRef.current;
    const pointer = pointerRef.current;
    if (
      current.kind !== 'ready' ||
      !pointer ||
      flightRef.current ||
      !matchesPointer(current.status, pointer)
    ) {
      return false;
    }
    const capture = tryCapture();
    if (!capture) {
      return false;
    }
    try {
      const slot = readLaunchSlot(capture, viewerId);
      if (
        slot.kind !== 'present' ||
        slot.pointer.operationId !== pointer.operationId
      ) {
        return false;
      }
      return clearLaunchPointer(capture, pointer);
    } catch {
      return false;
    }
  }, [tryCapture, viewerId]);

  const acknowledgeReady = useCallback((): boolean => {
    if (!removeReadyPointer()) {
      return false;
    }
    pointerRef.current = null;
    setPhase({ kind: 'opened' });
    return true;
  }, [removeReadyPointer, setPhase]);

  const createAnother = useCallback((): boolean => {
    const current = phaseRef.current;
    if (current.kind === 'ready') {
      if (!removeReadyPointer()) {
        return false;
      }
    } else if (current.kind === 'opened' && !flightRef.current) {
      const capture = tryCapture();
      if (!capture) {
        return false;
      }
      try {
        if (readLaunchSlot(capture, viewerId).kind !== 'absent') {
          return false;
        }
      } catch {
        return false;
      }
    } else {
      return false;
    }
    pointerRef.current = null;
    setPhase({ kind: 'idle' });
    return true;
  }, [removeReadyPointer, setPhase, tryCapture, viewerId]);

  // Owner activation/mount generation: invalidates old continuations; never submits.
  useEffect(() => {
    if (ownerState !== 'active') {
      return;
    }
    genRef.current += 1;
    flightRef.current = null;
    setChecking(false);
    if (phaseRef.current.kind !== 'opened') {
      setPhase({ kind: 'checking' });
    }
    void runCheck();
    return () => {
      genRef.current += 1;
      flightRef.current = null;
    };
    // `activation` restarts the check after a same-owner resume.
  }, [ownerState, activation, runCheck, setPhase]);

  // Poll only actual pending/preparing/composing, visible, single flight.
  const polling = phase.kind === 'polling';
  useEffect(() => {
    if (!polling || ownerState !== 'active') {
      return;
    }
    const intervalId = window.setInterval(() => {
      if (document.visibilityState !== 'hidden') {
        void runCheck();
      }
    }, POLL_MS);
    function onVisibility() {
      if (document.visibilityState === 'visible') {
        void runCheck();
      }
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [polling, ownerState, activation, runCheck]);

  return {
    phase,
    checking,
    canSubmit,
    beginLaunch,
    refreshStatus,
    acknowledgeReady,
    createAnother,
  };
}
