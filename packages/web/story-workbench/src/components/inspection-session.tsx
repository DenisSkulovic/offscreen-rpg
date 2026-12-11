'use client';

import { type Query, useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Workbench } from '@offscreen/story-play/schemas';
import { useDevEvents } from '../live/use-dev-events';
import {
  attemptEventsOptions,
  attemptUsageOptions,
  startRead,
  isConcealed,
  publicationChangesOptions,
  workbenchOptions,
} from '../queries';
import { AgentPanel, type AgentTab } from './agent-panel';
import { DocumentPanel } from './document-panel';

interface Loadable {
  isLoading: boolean;
}

/** What is being read in the open panels, for the polite status region. */
function loadingNotice(
  documents: boolean,
  agent: boolean,
  reads: Record<'manifest' | 'changes' | 'events' | 'usage', Loadable>,
): string {
  const notices: [boolean, string][] = [
    [
      documents && reads.manifest.isLoading,
      'Documents: loading the inspection manifest.',
    ],
    [
      documents && reads.changes.isLoading,
      'Documents: loading committed changes.',
    ],
    [
      agent && reads.manifest.isLoading,
      'Agent execution: loading the workbench.',
    ],
    [
      agent && reads.events.isLoading,
      'Agent execution: loading steps and tool calls.',
    ],
    [agent && reads.usage.isLoading, 'Agent execution: loading the expense.'],
  ];
  return notices
    .filter(([on]) => on)
    .map(([, text]) => text)
    .join(' ');
}

const POLL_RUNNING_MS = 2_000;
const POLL_OTHER_MS = 15_000;
const POLL_MAX_MS = 30_000;

/** The wait before the next poll. It doubles with each failure in a row. */
function usePollDelay() {
  const errorsAtLastSuccessRef = useRef(0);
  return (query: Query<Workbench, Error, Workbench, string[]>) => {
    const { status, data, errorUpdateCount, dataUpdatedAt, errorUpdatedAt } =
      query.state;
    // The count starts over when the query is reset.
    errorsAtLastSuccessRef.current =
      status === 'success'
        ? errorUpdateCount
        : Math.min(errorsAtLastSuccessRef.current, errorUpdateCount);
    const failures = errorUpdateCount - errorsAtLastSuccessRef.current;
    const base =
      data?.selected?.status === 'running' ? POLL_RUNNING_MS : POLL_OTHER_MS;
    // Jitter taken from the read times: it must not change between two renders, or the
    // timer would restart on each of them.
    const jitter = (dataUpdatedAt + errorUpdatedAt) % 500;
    return Math.min(base * 2 ** failures, POLL_MAX_MS) + jitter;
  };
}

/**
 * One stream and one set of reads for both panels. It is mounted only while a panel is open,
 * and draws into the panel elements of the layout. Every read has `gcTime: 0`, so nothing
 * read stays cached once this unmounts.
 */
export function InspectionSession({
  storyId,
  ownerTag,
  documentsElement,
  agentElement,
  statusElement,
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
  statusElement: HTMLElement | null;
  attempt: string | undefined;
  onPickAttempt: (attemptId: string | undefined) => void;
  tab: AgentTab;
  onTabChange: (tab: AgentTab) => void;
  onConcealed: () => void;
}>) {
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
    if (polling && attemptId) {
      startRead(() => refetch({ cancelRefetch: false }))();
    }
  }, [polling, attemptId, dataUpdatedAt, refetch]);

  // Changes are read only for the open left pane and only for the selected attempt's own
  // publication; never for a latest or neighbouring one.
  const publicationId = documentsElement
    ? (workbench?.selected?.publicationId ?? undefined)
    : undefined;
  const changes = useInfiniteQuery({
    ...publicationChangesOptions(ownerTag, storyId, publicationId ?? ''),
    enabled: !!publicationId,
  });
  const changePages = changes.isError ? [] : (changes.data?.pages ?? []);

  // The expense is read only while its tab is showing, for the selected attempt.
  const usageAttemptId = tab === 'usage' ? attemptId : undefined;
  const usage = useInfiniteQuery({
    ...attemptUsageOptions(ownerTag, storyId, usageAttemptId ?? ''),
    enabled: !!usageAttemptId,
  });
  const { refetch: refetchUsage } = usage;
  useEffect(() => {
    if (polling && usageAttemptId) {
      startRead(() => refetchUsage({ cancelRefetch: false }))();
    }
  }, [polling, usageAttemptId, dataUpdatedAt, refetchUsage]);

  const concealed =
    isConcealed(manifest.error) ||
    isConcealed(events.error) ||
    isConcealed(usage.error) ||
    isConcealed(changes.error);
  useLayoutEffect(() => {
    if (concealed) {
      onConcealed();
    }
  }, [concealed, onConcealed]);
  if (concealed) {
    return null;
  }

  const reads = { manifest, changes, events, usage };
  const notice = loadingNotice(!!documentsElement, !!agentElement, reads);
  return (
    <>
      {statusElement && createPortal(notice, statusElement)}
      {documentsElement &&
        createPortal(
          <DocumentPanel
            manifestLoading={manifest.isPending}
            manifestFailed={manifest.isError}
            onRetryManifest={startRead(manifest.refetch)}
            sequence={workbench?.selected?.publicationSequence ?? null}
            hasPublication={!!publicationId}
            pages={changePages}
            loading={changes.isLoading}
            readFailed={changes.isError}
            onRetry={startRead(changes.refetch)}
            hasMore={!changes.isError && changes.hasNextPage}
            onMore={startRead(changes.fetchNextPage)}
          />,
          documentsElement,
        )}
      {agentElement &&
        createPortal(
          <AgentPanel
            workbench={workbench}
            readFailed={manifest.isError || events.isError}
            onRetry={startRead(
              manifest.isError ? manifest.refetch : events.refetch,
            )}
            connection={connection}
            preview={preview}
            previewUnavailable={previewUnavailable}
            rowsLoading={events.isLoading}
            steps={pages.flatMap((page) => page.steps)}
            effects={pages.flatMap((page) => page.effects)}
            hasMoreRows={!events.isError && events.hasNextPage}
            onMoreRows={startRead(events.fetchNextPage)}
            pickedAttempt={attempt}
            onPickAttempt={onPickAttempt}
            tab={tab}
            onTabChange={onTabChange}
            usage={{
              loading: usage.isLoading,
              readFailed: usage.isError,
              onRetry: startRead(usage.refetch),
              pages: usage.isError ? [] : (usage.data?.pages ?? []),
              hasMore: !usage.isError && usage.hasNextPage,
              onMore: startRead(usage.fetchNextPage),
            }}
          />,
          agentElement,
        )}
    </>
  );
}
