'use client';

import {
  Button,
  Loading,
  Page,
  PageHeader,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import {
  type InfiniteData,
  useInfiniteQuery,
  type UseInfiniteQueryResult,
  useQuery,
} from '@tanstack/react-query';
import Link from 'next/link';
import { JournalEntry } from '../components/journal-entry';
import { StoryNav } from '../components/story-nav';
import {
  type PassagePage,
  passagePagesOptions,
  storyViewOptions,
} from '../queries';

export interface JournalScreenProps {
  storyId: string;
  ownerTag: string;
}

/** The published passages of a story, newest first. */
export function JournalScreen(props: JournalScreenProps) {
  return (
    <Page width="prose">
      <PageHeader title="Journal" />
      <StoryNav>
        <TextLink render={<Link href={`/stories/${props.storyId}`} />}>
          Back to the current passage
        </TextLink>
      </StoryNav>
      <Entries {...props} />
    </Page>
  );
}

function Entries({ storyId, ownerTag }: JournalScreenProps) {
  const pages = useInfiniteQuery(passagePagesOptions(ownerTag, storyId));
  // Observes a refusal already recorded for the whole story; it never reads.
  const story = useQuery({
    ...storyViewOptions(ownerTag, storyId),
    enabled: false,
  });
  if (story.data?.kind === 'refused') {
    return <p>This story is not available.</p>;
  }
  if (pages.isPending) {
    return (
      <Loading label="Loading the journal">
        <Skeleton className="h-48 w-full" />
      </Loading>
    );
  }
  if (!pages.data) {
    return (
      <ReadFailure
        title="The journal could not be loaded."
        onRetry={pages.refetch}
        retrying={pages.isFetching}
      />
    );
  }
  const passages = pages.data.pages.flatMap((page) =>
    page.kind === 'page' ? page.items : [],
  );
  return (
    <>
      {passages.length === 0 && <p>There are no passages yet.</p>}
      <ol className="space-y-8">
        {passages.map((passage) => (
          <JournalEntry
            key={passage.number}
            storyId={storyId}
            passage={passage}
          />
        ))}
      </ol>
      <OlderPassages pages={pages} />
      {pages.isRefetchError && (
        <ReadFailure
          title="The journal could not be refreshed."
          onRetry={pages.refetch}
          retrying={pages.isFetching}
        />
      )}
    </>
  );
}

type Pages = UseInfiniteQueryResult<InfiniteData<PassagePage>>;

/** Loaded only when asked; after a failure the same button asks again (SPW-28). */
function OlderPassages({ pages }: { pages: Pages }) {
  return (
    <>
      {pages.hasNextPage && (
        <Button
          pending={pages.isFetchingNextPage}
          onClick={() => {
            pages.fetchNextPage().catch(() => undefined);
          }}
        >
          Load older
        </Button>
      )}
      {pages.isFetchNextPageError && (
        <ReadFailure title="Older passages could not be loaded." />
      )}
    </>
  );
}
