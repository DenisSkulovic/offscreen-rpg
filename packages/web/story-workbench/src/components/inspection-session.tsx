'use client';

import {
  type Query,
  useInfiniteQuery,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useLayoutEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import type { Workbench } from '@offscreen/story-play/schemas';
import { useDevEvents } from '../live/use-dev-events';
import {
  attemptEventsOptions,
  attemptUsageOptions,
  devKeys,
  isConcealed,
  publicationChangesOptions,
  workbenchOptions,
} from '../queries';
import { AgentPanel, type AgentTab } from './agent-panel';
import { DocumentPanel } from './document-panel';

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
export function InspectionSession({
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
    if (polling && attemptId) {
      void refetch({ cancelRefetch: false });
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
      void refetchUsage({ cancelRefetch: false });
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

  return (
    <>
      {documentsElement &&
        createPortal(
          <DocumentPanel
            manifest={
              manifest.isError
                ? 'failed'
                : manifest.isPending
                  ? 'loading'
                  : 'ready'
            }
            onRetryManifest={() => void manifest.refetch()}
            sequence={workbench?.selected?.publicationSequence ?? null}
            hasPublication={!!publicationId}
            pages={changePages}
            loading={!!publicationId && changes.isPending}
            readFailed={changes.isError}
            onRetry={() => void changes.refetch()}
            hasMore={!changes.isError && changes.hasNextPage}
            onMore={() => void changes.fetchNextPage()}
          />,
          documentsElement,
        )}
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
            usage={{
              loading: !!usageAttemptId && usage.isPending,
              readFailed: usage.isError,
              onRetry: () => void usage.refetch(),
              pages: usage.isError ? [] : (usage.data?.pages ?? []),
              hasMore: !usage.isError && usage.hasNextPage,
              onMore: () => void usage.fetchNextPage(),
            }}
          />,
          agentElement,
        )}
    </>
  );
}
