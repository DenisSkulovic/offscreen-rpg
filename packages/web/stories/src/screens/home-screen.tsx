'use client';

import Link from 'next/link';
import { useQuery } from '@tanstack/react-query';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import type { HomeView } from '@offscreen/story-play/schemas';
import { LaunchList } from '../components/launch-list';
import { PRIMARY_LINK, TEXT_LINK } from '../components/link-styles';
import { PHASE_LABELS } from '../components/phase-label';
import { ReadFailure } from '../components/read-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { homeQueryOptions } from '../queries';
import { useLaunchPointer } from '../use-launch';

function HomeEntry({
  home,
  unresolved,
}: Readonly<{ home: HomeView; unresolved: boolean }>) {
  switch (home.view) {
    case 'continue':
      return (
        <section className="space-y-2 [overflow-wrap:anywhere]">
          <h2 className="text-lg font-semibold">{home.story.title}</h2>
          <p>{PHASE_LABELS[home.story.phase]}</p>
          <Link
            className={PRIMARY_LINK}
            href={`/stories/${home.story.storyId}`}
          >
            Continue
          </Link>
        </section>
      );
    case 'my-stories':
      return (
        <Link className={PRIMARY_LINK} href="/stories">
          My Stories
        </Link>
      );
    case 'begin':
      // An unfinished or unresolved launch may be a story: no "nothing yet" claim.
      return unresolved || home.launches.length > 0 ? null : (
        <Empty>
          <EmptyHeader>
            <EmptyTitle>No stories yet</EmptyTitle>
            <EmptyDescription>Your first story starts here.</EmptyDescription>
          </EmptyHeader>
          <Link className={PRIMARY_LINK} href="/stories/new">
            Begin
          </Link>
        </Empty>
      );
  }
}

export function HomeScreen({
  userId,
  ownerTag,
  initialHome,
}: Readonly<{
  userId: string;
  ownerTag: string;
  initialHome?: HomeView | undefined;
}>) {
  const pointer = useLaunchPointer(userId);
  const {
    data: home,
    isError,
    isFetching,
    refetch,
  } = useQuery({
    ...homeQueryOptions(ownerTag),
    ...(initialHome ? { initialData: initialHome } : {}),
  });
  // After a failed read, an earlier empty answer no longer proves there is nothing.
  const unproven = isError && home?.view === 'begin';

  return (
    <StoriesPage title="Home">
      {isError ? (
        <ReadFailure
          title="Your stories are unavailable"
          description={
            home && !unproven
              ? 'This page may be out of date.'
              : 'We could not read your stories. This does not mean you have none.'
          }
          onRetry={() => void refetch()}
          retrying={isFetching}
        />
      ) : null}
      {pointer ? (
        <p>
          A story you started in this tab is not confirmed yet.{' '}
          <Link
            className={TEXT_LINK}
            href={`/stories/launches/${pointer.operationId}`}
          >
            Check status
          </Link>
        </p>
      ) : null}
      {home ? (
        <>
          {unproven ? null : (
            <HomeEntry home={home} unresolved={pointer !== null} />
          )}
          <LaunchList launches={home.launches} more={home.moreLaunches} />
        </>
      ) : isError ? null : (
        <StoriesSkeleton />
      )}
    </StoriesPage>
  );
}
