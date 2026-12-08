'use client';

import {
  type Query,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import {
  type ReactNode,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';
import { createPortal } from 'react-dom';
import type { Workbench } from '@offscreen/story-play/schemas';
import { AgentPanel, type AgentTab } from '../components/agent-panel';
import { DocumentPanel } from '../components/document-panel';
import {
  type OpenPanels,
  type PanelName,
  useIsNarrow,
  WorkbenchLayout,
} from '../components/workbench-layout';
import { useDevEvents } from '../live/use-dev-events';
import {
  attemptEventsOptions,
  devKeys,
  isConcealed,
  workbenchOptions,
} from '../queries';

/** The URL state. Without `attempt` the screen follows the latest one. */
export type WorkbenchSelection = {
  attempt?: string | undefined;
  tab?: string | undefined;
};

export type WorkbenchScreenProps = {
  storyId: string;
  ownerTag: string;
  initial?: WorkbenchSelection;
};

export type EmbeddedWorkbenchProps = {
  /** Absent until the story is known: only the children are shown. */
  storyId: string | undefined;
  ownerTag: string;
  /** The player screen. Never remounted by anything the panels do. */
  children: ReactNode;
};

/** The developer panels around a player screen. They start closed. */
export function EmbeddedWorkbench(props: EmbeddedWorkbenchProps) {
  return <WorkbenchShell {...props} standalone={false} />;
}

/** The deep link. A new identity or story starts from nothing. */
export function WorkbenchScreen(props: WorkbenchScreenProps) {
  return (
    <main className="w-full p-4">
      <WorkbenchShell
        key={JSON.stringify([props.ownerTag, props.storyId])}
        {...props}
        standalone
      >
        <div className="space-y-4 p-2">
          <h1 className="text-xl font-semibold">Story workbench</h1>
          <nav aria-label="Story">
            <Link href={`/stories/${props.storyId}`} className="underline">
              Go to Now
            </Link>
          </nav>
        </div>
      </WorkbenchShell>
    </main>
  );
}

const ALL_CLOSED: OpenPanels = { documents: false, agent: false };
const ALL_OPEN: OpenPanels = { documents: true, agent: true };

/** Only which panels are open is remembered. Nothing read from a story is stored. */
const SAVED_PANELS_KEY = 'offscreen.workbench.panels';

function loadSavedPanels(): OpenPanels {
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(SAVED_PANELS_KEY) ?? 'null',
    ) as Partial<OpenPanels> | null;
    return {
      documents: saved?.documents === true,
      agent: saved?.agent === true,
    };
  } catch {
    return ALL_CLOSED;
  }
}

function savePanels(open: OpenPanels) {
  try {
    window.localStorage.setItem(SAVED_PANELS_KEY, JSON.stringify(open));
  } catch {
    // Storage is full or blocked: the choice lasts until the page is left.
  }
}

/** What belongs to one signed-in user looking at one story. */
type Inspection = {
  identity: string;
  attempt: string | undefined;
  tab: AgentTab;
  /** The API answered 404: no grant, or no such story. */
  concealed: boolean;
};

const startInspection = (
  identity: string,
  initial: WorkbenchSelection = {},
): Inspection => ({
  identity,
  attempt: initial.attempt,
  tab: initial.tab === 'preview' ? 'preview' : 'execution',
  concealed: false,
});

function WorkbenchShell({
  storyId,
  ownerTag,
  initial,
  standalone,
  children,
}: Readonly<
  EmbeddedWorkbenchProps & {
    initial?: WorkbenchSelection;
    /** Panels start open, the URL follows the selection, a refusal is "not found". */
    standalone: boolean;
  }
>) {
  const identity = JSON.stringify([ownerTag, storyId ?? null]);
  const [inspection, setInspection] = useState(() =>
    startInspection(identity, initial),
  );
  // Reset while rendering, so nothing is ever drawn with another story's selection.
  if (inspection.identity !== identity) {
    setInspection(startInspection(identity));
  }
  const { attempt, tab, concealed } = inspection;
  const change = (changes: Partial<Inspection>) =>
    setInspection((current) => ({ ...current, ...changes }));

  const [open, setOpen] = useState(standalone ? ALL_OPEN : ALL_CLOSED);
  // After mount, because the server render has no storage.
  useEffect(() => {
    if (!standalone) setOpen(loadSavedPanels());
  }, [standalone]);

  const narrow = useIsNarrow();
  const shown =
    narrow && open.documents && open.agent
      ? { documents: false, agent: true }
      : open;
  const toggle = (name: PanelName) => {
    const next = {
      ...(narrow ? ALL_CLOSED : open),
      [name]: !shown[name],
    };
    setOpen(next);
    if (!standalone) savePanels(next);
  };

  const [documentsElement, setDocumentsElement] = useState<HTMLElement | null>(
    null,
  );
  const [agentElement, setAgentElement] = useState<HTMLElement | null>(null);

  useEffect(() => {
    if (!standalone) return;
    const url = new URL(window.location.href);
    if (attempt) url.searchParams.set('attempt', attempt);
    else url.searchParams.delete('attempt');
    url.searchParams.set('tab', tab);
    window.history.replaceState(window.history.state, '', url);
  }, [standalone, attempt, tab]);

  if (concealed && standalone) notFound();

  const canInspect = storyId !== undefined && !concealed;
  return (
    <>
      <WorkbenchLayout
        center={children}
        panels={
          canInspect
            ? {
                open: shown,
                narrow,
                onToggle: toggle,
                refs: {
                  documents: setDocumentsElement,
                  agent: setAgentElement,
                },
              }
            : undefined
        }
      />
      {/* Beside the layout, not around it: restarting a session leaves the center alone. */}
      {canInspect && (shown.documents || shown.agent) && (
        <InspectionSession
          key={identity}
          storyId={storyId}
          ownerTag={ownerTag}
          documentsElement={shown.documents ? documentsElement : null}
          agentElement={shown.agent ? agentElement : null}
          attempt={attempt}
          onPickAttempt={(picked) => change({ attempt: picked })}
          tab={tab}
          onTabChange={(next) => change({ tab: next })}
          onConcealed={() => change({ concealed: true })}
        />
      )}
    </>
  );
}

const POLL_RUNNING_MS = 2_000;
const POLL_OTHER_MS = 15_000;
const POLL_MAX_MS = 30_000;

/** The wait before the next poll. It doubles with each failure in a row. */
function usePollDelay() {
  const errorsAtLastSuccess = useRef(0);
  return (query: Query<Workbench, Error, Workbench, string[]>) => {
    const { status, data, errorUpdateCount, dataUpdatedAt, errorUpdatedAt } =
      query.state;
    // The count starts over when the query is reset.
    errorsAtLastSuccess.current =
      status === 'success'
        ? errorUpdateCount
        : Math.min(errorsAtLastSuccess.current, errorUpdateCount);
    const failures = errorUpdateCount - errorsAtLastSuccess.current;
    const base =
      data?.selected?.status === 'running' ? POLL_RUNNING_MS : POLL_OTHER_MS;
    // Jitter taken from the read times: it must not change between two renders, or the
    // timer would restart on each of them.
    const jitter = (dataUpdatedAt + errorUpdatedAt) % 500;
    return Math.min(base * 2 ** failures, POLL_MAX_MS) + jitter;
  };
}

/** Drops everything read for this story once nothing on screen uses it. */
function useForgetOnUnmount(ownerTag: string, storyId: string) {
  const client = useQueryClient();
  useEffect(
    () => () => {
      // Later, so the queries of the closing session have let go first.
      queueMicrotask(() =>
        client.removeQueries({
          queryKey: devKeys.story(ownerTag, storyId),
          predicate: (query) => query.getObserversCount() === 0,
        }),
      );
    },
    [client, ownerTag, storyId],
  );
}

/**
 * One stream and one set of reads for both panels. It is mounted only while a panel is open,
 * and draws into the panel elements of the layout.
 */
function InspectionSession({
  storyId,
  ownerTag,
  documentsElement,
  agentElement,
  attempt,
  onPickAttempt,
  tab,
  onTabChange,
  onConcealed,
}: Readonly<{
  storyId: string;
  ownerTag: string;
  documentsElement: HTMLElement | null;
  agentElement: HTMLElement | null;
  attempt: string | undefined;
  onPickAttempt: (attemptId: string | undefined) => void;
  tab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
  onConcealed: () => void;
}>) {
  useForgetOnUnmount(ownerTag, storyId);
  const { connection, preview, previewUnavailable } = useDevEvents({
    storyId,
    ownerTag,
  });
  const polling = connection !== 'live';
  const pollDelay = usePollDelay();

  const manifest = useQuery({
    ...workbenchOptions(ownerTag, storyId, attempt),
    refetchInterval: (query) => (polling ? pollDelay(query) : false),
  });
  // A failed re-read may mean the grant changed: show nothing until one succeeds.
  const workbench = manifest.isError ? undefined : manifest.data;

  // Rows are read only for the agent panel.
  const attemptId = agentElement
    ? (workbench?.selected?.attemptId ?? undefined)
    : undefined;
  const events = useInfiniteQuery({
    ...attemptEventsOptions(ownerTag, storyId, attemptId ?? ''),
    enabled: !!attemptId,
  });
  const pages = events.isError ? [] : (events.data?.pages ?? []);

  // Without the stream, each successful poll reads the loaded rows again: a row can change
  // without anything new being added.
  const { refetch } = events;
  const { dataUpdatedAt } = manifest;
  useEffect(() => {
    if (polling && attemptId) void refetch({ cancelRefetch: false });
  }, [polling, attemptId, dataUpdatedAt, refetch]);

  const concealed = isConcealed(manifest.error) || isConcealed(events.error);
  useLayoutEffect(() => {
    if (concealed) onConcealed();
  }, [concealed, onConcealed]);
  if (concealed) return null;

  return (
    <>
      {documentsElement && createPortal(<DocumentPanel />, documentsElement)}
      {agentElement &&
        createPortal(
          <AgentPanel
            workbench={workbench}
            readFailed={manifest.isError || events.isError}
            onRetry={() =>
              void (manifest.isError ? manifest.refetch() : events.refetch())
            }
            connection={connection}
            preview={preview}
            previewUnavailable={previewUnavailable}
            steps={pages.flatMap((page) => page.steps)}
            effects={pages.flatMap((page) => page.effects)}
            hasMoreRows={!events.isError && events.hasNextPage}
            onMoreRows={() => void events.fetchNextPage()}
            pickedAttempt={attempt}
            onPickAttempt={onPickAttempt}
            tab={tab}
            onTabChange={onTabChange}
          />,
          agentElement,
        )}
    </>
  );
}
