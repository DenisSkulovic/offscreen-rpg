'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { useEffect, useState } from 'react';
import {
  Button,
  Skeleton,
  Tabs,
  TabsContent,
  TabsList,
  TabsTrigger,
} from '@offscreen/design-system';
import { AttemptSelector } from '../components/attempt-selector';
import { PreviewPane } from '../components/preview-pane';
import { Timeline } from '../components/timeline';
import { useDevEvents } from '../live/use-dev-events';
import {
  attemptEventsOptions,
  isConcealed,
  workbenchOptions,
} from '../queries';

const TABS = { execution: 'Execution', preview: 'Live preview' } as const;
type Tab = keyof typeof TABS;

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

/** A new identity or story starts from nothing. */
export function WorkbenchScreen(props: WorkbenchScreenProps) {
  return (
    <Workbench
      key={JSON.stringify([props.ownerTag, props.storyId])}
      {...props}
    />
  );
}

/** Polling covers a missing stream, only while admitted work is running. */
const pollDelay = (failures: number) =>
  Math.min(2000 * 2 ** failures, 30_000) + Math.random() * 500;

function Workbench({ storyId, ownerTag, initial = {} }: WorkbenchScreenProps) {
  const [attempt, setAttempt] = useState(initial.attempt);
  const [tab, setTab] = useState<Tab>(
    initial.tab === 'preview' ? 'preview' : 'execution',
  );
  const { connection, preview, previewUnavailable } = useDevEvents({
    storyId,
    ownerTag,
  });
  const polling = connection === 'unavailable';

  const manifest = useQuery({
    ...workbenchOptions(ownerTag, storyId, attempt),
    refetchInterval: (query) =>
      polling && query.state.data?.selected?.status === 'running'
        ? pollDelay(query.state.fetchFailureCount)
        : false,
  });
  const selected = manifest.data?.selected;
  const attemptId = selected?.attemptId ?? undefined;
  const events = useInfiniteQuery({
    ...attemptEventsOptions(ownerTag, storyId, attemptId ?? ''),
    enabled: !!attemptId,
  });

  // A poll that sees new facts reads the rows again.
  const revision = manifest.data?.revision;
  const { refetch } = events;
  useEffect(() => {
    if (polling && attemptId) {
      void refetch({ cancelRefetch: false });
    }
  }, [polling, attemptId, revision, refetch]);

  useEffect(() => {
    const url = new URL(window.location.href);
    if (attempt) {
      url.searchParams.set('attempt', attempt);
    } else {
      url.searchParams.delete('attempt');
    }
    url.searchParams.set('tab', tab);
    window.history.replaceState(window.history.state, '', url);
  }, [attempt, tab]);

  // Revoked or absent: the whole page, with everything read so far, is replaced.
  if (isConcealed(manifest.error) || isConcealed(events.error)) {
    notFound();
  }

  const data = manifest.data;
  return (
    <main className="mx-auto w-full max-w-5xl space-y-4 p-4">
      <h1 className="text-xl font-semibold">Story workbench</h1>
      <nav aria-label="Story">
        <Link href={`/stories/${storyId}`} className="underline">
          Go to Now
        </Link>
      </nav>
      {(manifest.isError || events.isError) && (
        <div role="alert" className="space-y-2">
          <p>The workbench could not be read right now.</p>
          <Button
            type="button"
            onClick={() =>
              void (manifest.isError ? manifest.refetch() : events.refetch())
            }
          >
            Try again
          </Button>
        </div>
      )}
      {!data ? (
        !manifest.isError && (
          <div role="status" aria-label="Loading the workbench">
            <span className="sr-only">Loading the workbench</span>
            <Skeleton className="h-40 w-full" />
          </div>
        )
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <AttemptSelector
              attempts={data.attempts}
              value={attemptId}
              onChange={setAttempt}
            />
            {attempt && (
              <Button
                type="button"
                variant="outline"
                onClick={() => setAttempt(undefined)}
              >
                Follow latest
              </Button>
            )}
            {data.attemptsTruncated && <span>Older attempts not listed</span>}
          </div>
          <p>
            Phase: {data.phase}
            {selected?.status && ` · Status: ${selected.status}`}
            {selected?.startState && ` · Start: ${selected.startState}`}
            {selected?.heldReason && ` · Held: ${selected.heldReason}`}
            {selected?.failureCode && ` · Failure: ${selected.failureCode}`}
            {` · Live: ${connection}`}
          </p>
          <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)}>
            <TabsList aria-label="Workbench views">
              {(Object.keys(TABS) as Tab[]).map((name) => (
                <TabsTrigger key={name} value={name}>
                  {TABS[name]}
                </TabsTrigger>
              ))}
            </TabsList>
            <TabsContent value="preview">
              <PreviewPane
                unavailable={previewUnavailable}
                connection={connection}
                preview={preview?.attemptId === attemptId ? preview : undefined}
              />
            </TabsContent>
            <TabsContent value="execution" className="space-y-4">
              <Timeline
                sections={data.sections}
                steps={events.data?.pages.flatMap((page) => page.steps) ?? []}
                effects={
                  events.data?.pages.flatMap((page) => page.effects) ?? []
                }
              />
              {events.hasNextPage && (
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => void events.fetchNextPage()}
                >
                  More rows
                </Button>
              )}
            </TabsContent>
          </Tabs>
        </>
      )}
    </main>
  );
}
