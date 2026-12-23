'use client';

import Link from 'next/link';
import { useInfiniteQuery } from '@tanstack/react-query';
import {
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import type { StoryPage, StorySummary } from '@offscreen/story-play/schemas';
import { PRIMARY_LINK, TEXT_LINK } from '../components/link.styles';
import { ReadFailure } from '../components/read-failure';
import { StoriesPage } from '../components/stories-page';
import { StoriesSkeleton } from '../components/stories-skeleton';
import { storyListQueryOptions } from '../queries';
import { readAgain } from '../read-again';
import type { StartRecord } from '../start.types';
import { useStartRecord } from '../use-start-record';

/** The one dominant action the read supports: Continue, My Stories or Begin (STW-2). */
function HomeEntry({
  stories,
  more,
}: Readonly<{ stories: StorySummary[]; more: boolean }>) {
  const [only] = stories;
  if (only && stories.length === 1 && !more) {
    return (
      <section className="space-y-2 [overflow-wrap:anywhere]">
        <h2 className="text-lg font-semibold">{only.title}</h2>
        <Link className={PRIMARY_LINK} href={`/stories/${only.storyId}`}>
          Continue
        </Link>
      </section>
    );
  }
  if (stories.length > 0) {
    return (
      <Link className={PRIMARY_LINK} href="/stories">
        My Stories
      </Link>
    );
  }
  return (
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

/** The home view once read, or its skeleton while it is read; nothing after a failed first read. */
function HomeBody({
  data,
  record,
  failed,
}: Readonly<{
  data: { pages: StoryPage[] } | undefined;
  record: StartRecord | null;
  failed: boolean;
}>) {
  if (data === undefined) {
    return failed ? null : <StoriesSkeleton />;
  }
  const stories = data.pages.flatMap((page) => page.items);
  // After a failed read, an earlier empty answer no longer proves there is nothing.
  if (record || (failed && stories.length === 0)) {
    return null;
  }
  return (
    <HomeEntry stories={stories} more={data.pages.at(-1)?.next !== undefined} />
  );
}

function UnresolvedNotice({ record }: Readonly<{ record: StartRecord }>) {
  return (
    <p>
      A story you started in this tab is not confirmed yet.{' '}
      <Link
        className={TEXT_LINK}
        href={`/stories/starts/${encodeURIComponent(record.clientKey)}`}
      >
        Check status
      </Link>
    </p>
  );
}

export function HomeScreen({
  ownerTag,
  initialHome,
}: Readonly<{
  ownerTag: string;
  initialHome?: StoryPage | undefined;
}>) {
  const record = useStartRecord(ownerTag);
  const { data, isError, isFetching, refetch } = useInfiniteQuery({
    ...storyListQueryOptions(ownerTag),
    ...(initialHome
      ? { initialData: { pages: [initialHome], pageParams: [undefined] } }
      : {}),
  });
  const known = data?.pages.some((page) => page.items.length > 0) ?? false;

  return (
    <StoriesPage title="Home">
      {isError ? (
        <ReadFailure
          title="Your stories are unavailable"
          description={
            known
              ? 'This page may be out of date.'
              : 'We could not read your stories. This does not mean you have none.'
          }
          onRetry={readAgain(() => refetch({ cancelRefetch: false }))}
          retrying={isFetching}
        />
      ) : null}
      {record ? <UnresolvedNotice record={record} /> : null}
      <HomeBody data={data} record={record} failed={isError} />
    </StoriesPage>
  );
}
