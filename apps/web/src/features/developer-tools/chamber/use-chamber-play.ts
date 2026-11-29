'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type { StorySnapshot } from '@offscreen/story-interface/stories';
import {
  preferNewerSnapshot,
  readChamberInspector,
  readSnapshotFromResponse,
  readStorySnapshot,
  submitStoryJson,
} from './transport';
import type { ChamberInspector } from '@offscreen/lab-interface/chamber';
import {
  assertCurrentOwner,
  useWebOwner,
  type OwnerCapture,
} from '@/src/shared/api/web-owner';

/** `capture` is frozen with the operation in memory only (never persisted). */
type PendingCommand = { id: string; body: unknown; capture: OwnerCapture };

export function useChamberPlay(args: {
  initial: StorySnapshot | null;
  initialId: string | null;
}) {
  const owner = useWebOwner();
  const { fence, activation } = owner;
  const [story, setStory] = useState(args.initial);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [inspector, setInspector] = useState<ChamberInspector | null>(null);
  const [inspectorError, setInspectorError] = useState('');
  const [inspectorPending, setInspectorPending] = useState(false);
  const startOperationId = useRef(args.initialId);
  const [scenario, setScenario] = useState('chamber.v3');
  const responseOperation = useRef<PendingCommand | null>(null);
  const controlOperation = useRef<PendingCommand | null>(null);
  const hasWaiting = story?.waiting != null || story?.decision != null;
  const storyId = story?.id;
  const storyRevision = story?.revision;
  const storyViewVersion = story?.viewVersion;

  function acceptSnapshot(next: StorySnapshot) {
    setStory((prior) => preferNewerSnapshot(prior, next));
  }

  const refreshInspector = useCallback(
    async (targetStoryId: string, signal?: AbortSignal) => {
      // Captured once, synchronously, before the first await.
      let capture: OwnerCapture;
      try {
        capture = fence.capture();
      } catch {
        return;
      }
      const live = () => !signal?.aborted && fence.isCurrent(capture);
      setInspectorPending(true);
      try {
        const next = await readChamberInspector(capture, targetStoryId, signal);
        if (!live()) {
          return;
        }
        setInspector(next);
        setInspectorError(
          next
            ? ''
            : 'Inspector is unavailable. Use the local Chamber launcher for developer tools.',
        );
      } catch {
        if (live()) {
          setInspectorError(
            'Inspector could not be loaded. Retry refresh or reload.',
          );
        }
      } finally {
        if (live()) {
          setInspectorPending(false);
        }
      }
    },
    [fence],
  );

  useEffect(() => {
    if (!storyId) {
      setInspector(null);
      setInspectorError('');
      return;
    }
    const controller = new AbortController();
    void refreshInspector(storyId, controller.signal);
    return () => {
      controller.abort();
    };
  }, [refreshInspector, storyId, storyRevision, storyViewVersion, activation]);

  useEffect(() => {
    if (!hasWaiting || !storyId) {
      return;
    }
    const pollingStoryId = storyId;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function refresh() {
      let capture: OwnerCapture;
      try {
        // Each tick captures before its await; an inactive owner stops polling.
        capture = fence.capture();
      } catch {
        return;
      }
      try {
        const latest = await readStorySnapshot(
          capture,
          pollingStoryId,
          controller.signal,
        );
        if (!controller.signal.aborted && fence.isCurrent(capture)) {
          setStory((prior) => preferNewerSnapshot(prior, latest));
        }
      } catch {
        /* Failed reads never advance the story; reopening also recovers it. */
      }
      if (!controller.signal.aborted && fence.isCurrent(capture)) {
        timer = setTimeout(() => void refresh(), 2000);
      }
    }
    timer = setTimeout(() => void refresh(), 2000);
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [hasWaiting, storyId, fence, activation]);

  /**
   * Operation capture, taken synchronously before any await. A fresh operation
   * captures the current owner; an explicit user retry of the same frozen
   * operation keeps its capture while current, otherwise rebinds to the
   * explicit current owner. Returns null when the owner is not active.
   */
  function captureFor(frozen: PendingCommand | null): OwnerCapture | null {
    if (frozen && fence.isCurrent(frozen.capture)) {
      return frozen.capture;
    }
    try {
      const capture = fence.capture();
      if (frozen) {
        frozen.capture = capture;
      }
      return capture;
    } catch {
      return null;
    }
  }

  async function control(action?: 'pause' | 'resume') {
    if (!story || pending) {
      return;
    }
    const frozenBefore = controlOperation.current;
    if (!frozenBefore) {
      if (!action || !story.waiting?.canControl) {
        return;
      }
    } else if (action) {
      return;
    }
    const capture = captureFor(frozenBefore);
    if (!capture) {
      return;
    }
    if (!controlOperation.current) {
      controlOperation.current = {
        id: crypto.randomUUID(),
        body: {
          intervalId: story.current.id,
          expectedControlRevision: story.waiting!.controlRevision,
          action,
        },
        capture,
      };
    }
    const operation = controlOperation.current;
    setPending(true);
    setError('');
    try {
      const response = await submitStoryJson(capture, {
        url: `/stories/${story.id}/controls/${operation.id}`,
        body: operation.body,
      });
      assertCurrentOwner(capture);
      if (response.status === 409) {
        const latest = await readStorySnapshot(capture, story.id);
        assertCurrentOwner(capture);
        acceptSnapshot(latest);
        setError(
          'The wait changed or is already due. The current saved situation is shown.',
        );
      } else {
        if (!response.ok) {
          throw new Error('Unavailable');
        }
        const next = await readSnapshotFromResponse(response);
        assertCurrentOwner(capture);
        acceptSnapshot(next);
      }
      controlOperation.current = null;
    } catch {
      if (fence.isCurrent(capture)) {
        setError(
          'Could not confirm the control. Retry the same request or reload.',
        );
      }
    } finally {
      // Local lock only; never carries owner data.
      setPending(false);
    }
  }

  async function respond(optionId?: string) {
    if (!story || pending || !story.canRespond || !story.current.interaction) {
      return;
    }
    const frozenBefore = responseOperation.current;
    if (!frozenBefore) {
      if (!optionId) {
        return;
      }
    } else if (optionId) {
      return;
    }
    const capture = captureFor(frozenBefore);
    if (!capture) {
      return;
    }
    if (!responseOperation.current) {
      responseOperation.current = {
        id: crypto.randomUUID(),
        body: {
          expectedRevision: story.revision,
          submission: {
            interactionId: story.current.interaction.id,
            answer: { kind: 'choice.v1', optionId },
          },
        },
        capture,
      };
    }
    const operation = responseOperation.current;
    setPending(true);
    setError('');
    try {
      const response = await submitStoryJson(capture, {
        url: `/stories/${story.id}/responses/${operation.id}`,
        body: operation.body,
      });
      assertCurrentOwner(capture);
      if (response.status === 409) {
        const latest = await readStorySnapshot(capture, story.id);
        assertCurrentOwner(capture);
        acceptSnapshot(latest);
        responseOperation.current = null;
        setError('The situation changed. The latest saved scene is shown.');
      } else {
        if (!response.ok) {
          throw new Error('Unavailable');
        }
        const next = await readSnapshotFromResponse(response);
        assertCurrentOwner(capture);
        acceptSnapshot(next);
        responseOperation.current = null;
      }
    } catch {
      if (fence.isCurrent(capture)) {
        setError(
          'Could not confirm this choice. Retry the same choice or reload to check saved progress.',
        );
      }
    } finally {
      setPending(false);
    }
  }

  async function start() {
    if (pending || story) {
      return;
    }
    // Captured before the history write and before the first await.
    let capture: OwnerCapture;
    try {
      capture = fence.capture();
    } catch {
      return;
    }
    startOperationId.current ??= crypto.randomUUID();
    const operationId = startOperationId.current;
    window.history.replaceState(null, '', `/chamber?id=${operationId}`);
    setPending(true);
    setError('');
    try {
      const response = await submitStoryJson(capture, {
        url: `/stories/${operationId}/chamber`,
        body: { scenario },
      });
      assertCurrentOwner(capture);
      if (!response.ok) {
        throw new Error('Unavailable');
      }
      const next = await readSnapshotFromResponse(response);
      assertCurrentOwner(capture);
      acceptSnapshot(next);
    } catch {
      if (fence.isCurrent(capture)) {
        setError(
          'Could not confirm the saved story. Retry the same request or reload. If your session expired, sign in again.',
        );
      }
    } finally {
      setPending(false);
    }
  }

  return {
    story,
    pending,
    error,
    inspector,
    inspectorError,
    inspectorPending,
    refreshInspector: () => {
      if (storyId) {
        void refreshInspector(storyId);
      }
    },
    scenario,
    setScenario,
    startOperationId,
    responseOperation,
    controlOperation,
    control,
    respond,
    start,
  };
}
