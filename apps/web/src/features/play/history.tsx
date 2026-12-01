'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { flattenUniqueById } from '@/src/shared/api/list-page';
import { useWebOwner } from '@/src/shared/api/web-owner';
import { queryKeys } from '@/src/shared/api/query-keys';
import {
  storyHistoricalSceneOptions,
  type CheckpointSelection,
} from '@/src/shared/api/story-historical-query';
import {
  assertAdmission,
  assertResourceGate,
  captureResourceGate,
  getResourceGate,
  recoverResource,
  type PlayAdmission,
  useResourceGate,
} from '@/src/shared/api/resource-read-authority';
import { storyHistoryInfiniteOptions } from '@/src/shared/api/story-history-query';
import { ForkHistoricalScene } from './fork-historical-scene';
import './ui/story-frame.css';

type HistoryItem = {
  id: string;
  sequence: number;
  content: { title: string; paragraphs: readonly string[] };
};

const EXCERPT_LIMIT = 80;

function excerpt(paragraph: string | undefined) {
  const trimmed = paragraph?.trim() ?? '';
  if (trimmed.length <= EXCERPT_LIMIT) return trimmed;
  return `${trimmed.slice(0, EXCERPT_LIMIT - 1)}…`;
}

function byPublication(items: readonly HistoryItem[]) {
  return [...items].sort((left, right) => left.sequence - right.sequence);
}

type SelectedPassage = Readonly<{ id: string; sequence: number }>;

type CustodyState = {
  scope: string;
  opened: boolean;
  selected: SelectedPassage | null;
  generation: number;
  dropped: boolean;
};

const CHECKPOINT_HASH = /^[0-9a-f]{64}$/;

/**
 * Story-keyed Journal custody: opened, selected identity, selection generation
 * and dropped marker. Holds no prose or DTO. Mount it above any neutral
 * refusal return so selection identity survives root refusal.
 */
export function useStoryHistoryCustody(viewerId: string, storyId: string) {
  const scope = `${viewerId}\u0000${storyId}`;
  const fresh = (): CustodyState => ({
    scope,
    opened: false,
    selected: null,
    generation: 0,
    dropped: false,
  });
  const [raw, setRaw] = useState<CustodyState>(fresh);
  const state = raw.scope === scope ? raw : fresh();
  const scopeRef = useRef(scope);
  const selectedRef = useRef<SelectedPassage | null>(null);
  const generationRef = useRef(0);
  const modeEpochRef = useRef(0);
  const modeActiveRef = useRef(false);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    if (scopeRef.current === scope) return;
    scopeRef.current = scope;
    selectedRef.current = null;
    generationRef.current += 1;
    modeEpochRef.current += 1;
    setRaw({
      scope,
      opened: false,
      selected: null,
      generation: generationRef.current,
      dropped: false,
    });
  }, [scope]);

  const update = useCallback((patch: Partial<Omit<CustodyState, 'scope'>>) => {
    setRaw((prev) => {
      const base: CustodyState =
        prev.scope === scopeRef.current
          ? prev
          : {
              scope: scopeRef.current,
              opened: false,
              selected: null,
              generation: generationRef.current,
              dropped: false,
            };
      return { ...base, ...patch };
    });
  }, []);

  const select = useCallback(
    (next: SelectedPassage | null, dropped = false) => {
      const current = selectedRef.current;
      const same =
        (current?.id ?? null) === (next?.id ?? null) &&
        (current?.sequence ?? null) === (next?.sequence ?? null);
      if (same) {
        if (dropped) update({ dropped: true });
        else if (next) update({ dropped: false });
        return;
      }
      selectedRef.current = next;
      generationRef.current += 1;
      update({
        selected: next,
        generation: generationRef.current,
        dropped,
      });
    },
    [update],
  );

  const setOpened = useCallback(
    (opened: boolean) => update({ opened }),
    [update],
  );

  const setModeActive = useCallback((active: boolean) => {
    if (modeActiveRef.current === active) return;
    modeActiveRef.current = active;
    // Leaving the active mode invalidates every earlier recovery capture.
    if (!active) modeEpochRef.current += 1;
  }, []);

  /** Immutable capture of the current selection; null without a selection. */
  const captureSelection = useCallback((): CheckpointSelection | null => {
    const selected = selectedRef.current;
    if (!selected) return null;
    const generation = generationRef.current;
    const modeEpoch = modeEpochRef.current;
    const capturedScope = scopeRef.current;
    return Object.freeze({
      passageId: selected.id,
      generation,
      isCurrent: () =>
        mountedRef.current &&
        scopeRef.current === capturedScope &&
        generationRef.current === generation &&
        modeEpochRef.current === modeEpoch &&
        modeActiveRef.current &&
        selectedRef.current?.id === selected.id,
    });
  }, []);

  return {
    opened: state.opened,
    selected: state.selected,
    generation: state.generation,
    dropped: state.dropped,
    setOpened,
    select,
    setModeActive,
    captureSelection,
  };
}

export type StoryHistoryCustody = ReturnType<typeof useStoryHistoryCustody>;

export function StoryHistoryView({
  viewerId,
  storyId,
}: {
  viewerId: string;
  storyId: string;
}) {
  const custody = useStoryHistoryCustody(viewerId, storyId);
  return (
    <StoryHistoryContent
      viewerId={viewerId}
      storyId={storyId}
      custody={custody}
    />
  );
}

/**
 * Journal content. Without `admission` it is the standalone Chamber reader.
 * With `admission`, a null root token or a non-current mode is a refusal and
 * issues no reads and paints nothing.
 */
export function StoryHistoryContent({
  viewerId,
  storyId,
  custody,
  admission,
}: {
  viewerId: string;
  storyId: string;
  custody: StoryHistoryCustody;
  admission?: PlayAdmission;
}) {
  const queryClient = useQueryClient();
  const owner = useWebOwner();
  const capture = owner.renderCapture;
  const {
    opened,
    selected: selection,
    dropped: droppedSelection,
    setOpened,
  } = custody;
  const active =
    admission === undefined
      ? true
      : admission.root !== null && admission.isCurrentMode();
  const historyGate = useResourceGate(queryClient, {
    viewerId,
    storyId,
    kind: 'history',
  });
  const checkpointGate = useResourceGate(queryClient, {
    viewerId,
    storyId,
    kind: 'checkpoint',
    sequence: selection?.sequence ?? 0,
  });
  const readsOpen = active && !historyGate.refused;
  const { setModeActive, captureSelection } = custody;

  useLayoutEffect(() => {
    setModeActive(active);
    return () => setModeActive(false);
  }, [active, setModeActive]);

  const checkpointSelection = useMemo(
    () => (active && selection ? captureSelection() : null),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      active,
      selection?.id,
      selection?.sequence,
      custody.generation,
      captureSelection,
    ],
  );

  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isFetchingNextPage,
    isFetching,
    isLoading,
    isSuccess,
    refetch: refetchHistory,
  } = useInfiniteQuery({
    ...storyHistoryInfiniteOptions(capture, viewerId, storyId),
    enabled: opened && readsOpen,
  });
  const items = readsOpen ? flattenUniqueById(data?.pages) : [];
  const pending =
    isFetchingNextPage || (opened && readsOpen && (isLoading || isFetching));
  const publication = byPublication(items);
  const selected =
    items.find(
      (item) =>
        item.id === selection?.id && item.sequence === selection.sequence,
    ) ?? null;
  const selectedIndex = selected
    ? publication.findIndex((item) => item.id === selected.id)
    : -1;
  const previous = selectedIndex > 0 ? publication[selectedIndex - 1] : null;
  const next =
    selectedIndex >= 0 && selectedIndex < publication.length - 1
      ? publication[selectedIndex + 1]
      : null;
  const atOlderEdge = Boolean(selected && publication[0]?.id === selected.id);
  const checkpointOpen =
    readsOpen && !checkpointGate.refused && checkpointSelection !== null;
  const historicalQuery = useQuery({
    ...storyHistoricalSceneOptions(
      capture,
      viewerId,
      storyId,
      selection?.sequence ?? 1,
      checkpointSelection ?? undefined,
    ),
    enabled: opened && selected !== null && checkpointOpen,
    // A retained cache entry is never authority while the gate is closed.
  });
  const rawScene = historicalQuery.data;
  const scene =
    checkpointOpen &&
    rawScene &&
    selected &&
    rawScene.id === storyId &&
    rawScene.asOfSequence === selected.sequence &&
    rawScene.current.id === selected.id &&
    rawScene.canRespond === false &&
    CHECKPOINT_HASH.test(rawScene.checkpointHash)
      ? rawScene
      : null;

  // Drop only on a definitive, complete, authorized result that lacks the passage.
  const complete =
    opened &&
    readsOpen &&
    isSuccess &&
    !isFetching &&
    !error &&
    !hasNextPage &&
    data !== undefined;
  const missing =
    selection !== null && !items.some((item) => item.id === selection.id);
  const { select } = custody;
  useEffect(() => {
    if (!complete || !missing) return;
    select(null, true);
  }, [complete, missing, select]);

  // Render-captured custody: callbacks (including an old captured click) check
  // the exact rendered tokens, never a fresh capture (READ-AUTHORITY C/D).
  const scopeKey = `${viewerId}\u0000${storyId}`;
  const liveScopeRef = useRef<string | null>(null);
  useLayoutEffect(() => {
    liveScopeRef.current = scopeKey;
    return () => {
      liveScopeRef.current = null;
    };
  }, [scopeKey]);
  const historyRef = { viewerId, storyId, kind: 'history' } as const;
  const historyToken = captureResourceGate(queryClient, historyRef, capture);
  const renderedHistoryBarrier = historyGate.barrier;
  const renderedCheckpointBarrier = checkpointGate.barrier;
  const checkpointSequence = selection?.sequence ?? null;

  const admitted = () => {
    if (liveScopeRef.current !== scopeKey) return false;
    try {
      if (admission) assertAdmission(queryClient, admission);
      return true;
    } catch {
      return false;
    }
  };
  /** Normal reads: original admission plus the exact open history token. */
  const readsAdmitted = () => {
    if (!admitted() || !historyToken) return false;
    try {
      assertResourceGate(queryClient, historyToken);
      return true;
    } catch {
      return false;
    }
  };
  /** Explicit chronology Check: refused latch, same rendered barrier. */
  const chronologyCheckAllowed = () => {
    if (!capture || !admitted()) return false;
    const now = getResourceGate(queryClient, historyRef);
    return now.refused && now.barrier === renderedHistoryBarrier;
  };
  const checkHistory = () => {
    if (!capture || !chronologyCheckAllowed()) return;
    void recoverResource(
      queryClient,
      historyRef,
      capture,
      (options) => refetchHistory(options),
      undefined,
      chronologyCheckAllowed,
    );
  };
  const checkpointCheckAllowed = () => {
    if (!capture || !selection || !checkpointSelection) return false;
    if (!readsAdmitted() || !checkpointSelection.isCurrent()) return false;
    const now = getResourceGate(queryClient, {
      viewerId,
      storyId,
      kind: 'checkpoint',
      sequence: selection.sequence,
    });
    return (
      checkpointSequence === selection.sequence &&
      now.refused &&
      now.barrier === renderedCheckpointBarrier
    );
  };
  const checkCheckpoint = () => {
    if (!capture || !selection || !checkpointSelection) return;
    if (!checkpointCheckAllowed()) return;
    void recoverResource(
      queryClient,
      { viewerId, storyId, kind: 'checkpoint', sequence: selection.sequence },
      capture,
      (options) => historicalQuery.refetch(options),
      checkpointSelection,
      checkpointCheckAllowed,
    );
  };

  if (!active) return null;
  if (historyGate.refused) {
    return (
      <section className="story-frame__journal" aria-label="Saved chronology">
        <h2 className="story-frame__threshold-heading">Chronology</h2>
        <p className="story-frame__stage-status" role="status">
          Saved chronology is unavailable.
        </p>
        <button
          type="button"
          className="story-frame__intention story-frame__intention--explore"
          onClick={checkHistory}
        >
          Check saved chronology
        </button>
      </section>
    );
  }

  return (
    <section
      className="story-frame__journal"
      aria-label="Saved chronology"
      aria-busy={pending}
    >
      <h2 className="story-frame__threshold-heading">Chronology</h2>
      <p className="story-frame__intention-support">
        Published passages only. Browsing here does not advance fictional time
        or reopen past choices.
      </p>
      <button
        type="button"
        className="story-frame__intention story-frame__intention--explore"
        disabled={pending}
        onClick={() => {
          if (!opened) {
            setOpened(true);
            return;
          }
          if (!readsAdmitted()) return;
          custody.select(null);
          void queryClient.resetQueries({
            queryKey: queryKeys.storyHistory(viewerId, storyId),
          });
        }}
      >
        {opened ? 'Show latest passages' : 'Read saved passages'}
      </button>
      {opened && !selection ? (
        <>
          <p className="story-frame__intention-support">
            Newest first. Open one saved passage to read it. Earlier choices are
            history, not buttons to play again.
          </p>
          {droppedSelection ? (
            <p className="story-frame__stage-status" role="status">
              That saved passage is no longer in the loaded history.
            </p>
          ) : null}
          {!pending && items.length === 0 ? (
            <p className="story-frame__intention-support">
              No passages in this range. A quiet stretch with no published
              events is legitimate — nothing is invented here.
            </p>
          ) : null}
          <ol className="story-frame__journal-list">
            {items.map((entry) => (
              <li key={entry.id}>
                <button
                  type="button"
                  className="story-frame__intention story-frame__intention--explore"
                  onClick={() => {
                    custody.select({
                      id: entry.id,
                      sequence: entry.sequence,
                    });
                  }}
                >
                  {entry.sequence}. {entry.content.title}
                  <span className="story-frame__intention-support">
                    {excerpt(entry.content.paragraphs[0])}
                  </span>
                </button>
              </li>
            ))}
          </ol>
          {hasNextPage ? (
            <button
              type="button"
              className="story-frame__intention story-frame__intention--explore"
              disabled={pending}
              onClick={() => {
                if (isFetchingNextPage || !hasNextPage) return;
                if (!readsAdmitted()) return;
                void fetchNextPage();
              }}
            >
              Load older
            </button>
          ) : items.length > 0 ? (
            <p className="story-frame__intention-support" role="status">
              End of saved passages.
            </p>
          ) : null}
        </>
      ) : null}
      {selected ? (
        <article aria-label="Saved passage">
          <p className="story-frame__intention-support">
            Saved passage. This is not the current situation.
          </p>
          <h3 className="story-frame__passage-title" tabIndex={-1}>
            {selected.sequence}. {selected.content.title}
          </h3>
          <div className="story-frame__passage">
            {selected.content.paragraphs.map((text, index) => (
              <p key={index}>{text}</p>
            ))}
          </div>
          {scene ? (
            <p className="story-frame__intention-support">
              Frozen scene {scene.asOfSequence}. Items and facts are this
              checkpoint, not the live story.
              {scene.items.length
                ? ` ${scene.items
                    .map((item) => `${item.label} (${item.holderKey})`)
                    .join(', ')}.`
                : ''}
            </p>
          ) : null}
          {checkpointGate.refused ? (
            <>
              <p className="story-frame__intention-support">
                This saved scene is unavailable.
              </p>
              <button
                type="button"
                className="story-frame__intention story-frame__intention--explore"
                onClick={checkCheckpoint}
              >
                Check saved scene
              </button>
            </>
          ) : historicalQuery.isError ||
            (rawScene !== undefined && scene === null) ? (
            <p className="story-frame__intention-support">
              This saved scene is not an independent fork point.
            </p>
          ) : null}
          {scene ? (
            <ForkHistoricalScene
              sourceStoryId={storyId}
              scene={scene}
              handoff={
                admission && checkpointSelection
                  ? {
                      mode: 'explicit',
                      admission,
                      history: captureResourceGate(
                        queryClient,
                        { viewerId, storyId, kind: 'history' },
                        capture,
                      ),
                      checkpoint: captureResourceGate(
                        queryClient,
                        {
                          viewerId,
                          storyId,
                          kind: 'checkpoint',
                          sequence: scene.asOfSequence,
                        },
                        capture,
                      ),
                      selection: checkpointSelection,
                    }
                  : undefined
              }
            />
          ) : null}
          <button
            type="button"
            className="story-frame__intention story-frame__intention--explore"
            disabled={!previous || pending}
            onClick={() => {
              if (!previous) return;
              custody.select({
                id: previous.id,
                sequence: previous.sequence,
              });
            }}
          >
            Previous saved passage
          </button>
          <button
            type="button"
            className="story-frame__intention story-frame__intention--explore"
            disabled={!next || pending}
            onClick={() => {
              if (!next) return;
              custody.select({ id: next.id, sequence: next.sequence });
            }}
          >
            Next saved passage
          </button>
          {atOlderEdge && hasNextPage ? (
            <button
              type="button"
              className="story-frame__intention story-frame__intention--explore"
              disabled={pending}
              onClick={() => {
                if (isFetchingNextPage || !hasNextPage) return;
                if (!readsAdmitted()) return;
                void fetchNextPage();
              }}
            >
              Load older
            </button>
          ) : null}
          {atOlderEdge && !hasNextPage ? (
            <p className="story-frame__intention-support" role="status">
              End of saved passages.
            </p>
          ) : null}
          <button
            type="button"
            className="story-frame__intention story-frame__intention--explore"
            onClick={() => custody.select(null)}
          >
            Back to the overview
          </button>
        </article>
      ) : null}
      {error ? (
        <p className="story-frame__stage-status" role="status">
          History could not be loaded. Try again; if your session expired, sign
          in again.
        </p>
      ) : null}
    </section>
  );
}
