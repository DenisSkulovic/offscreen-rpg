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
import { PRIMARY_LINK } from '../components/link-styles';
import { PHASE_LABELS } from '../components/phase-label';
import { ReadFailure } from '../components/read-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { homeQueryOptions } from '../queries';

function HomeEntry({ home }: Readonly<{ home: HomeView }>) {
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
      // An unfinished launch means there is something already: no "nothing yet" claim.
      return home.launches.length > 0 ? null : (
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
  ownerTag,
  initialHome,
}: Readonly<{ ownerTag: string; initialHome?: HomeView }>) {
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
      {home ? (
        <>
          {unproven ? null : <HomeEntry home={home} />}
          <LaunchList launches={home.launches} more={home.moreLaunches} />
        </>
      ) : isError ? null : (
        <StoriesSkeleton />
      )}
    </StoriesPage>
  );
}
