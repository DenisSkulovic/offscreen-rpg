import Link from 'next/link';
import {
  ButtonLink,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { MY_STORIES_HREF, NEW_STORY_HREF, storyHref } from '../address';

interface HomeEntryProps {
  stories: readonly StorySummary[];
  /** The server has more than these. */
  hasMore: boolean;
}

/** The one dominant action the read supports: Continue, My stories or Begin (STW-2). */
export function HomeEntry({ stories, hasMore }: HomeEntryProps) {
  const [only] = stories;
  if (hasMore || stories.length > 1) {
    return (
      <ButtonLink size="touch" render={<Link href={MY_STORIES_HREF} />}>
        My stories
      </ButtonLink>
    );
  }
  if (only) {
    return (
      <section className="space-y-2">
        <h2 dir="auto" className="text-lg font-semibold wrap-anywhere">
          {only.title}
        </h2>
        <ButtonLink
          size="touch"
          render={<Link href={storyHref(only.storyId)} />}
        >
          Continue
        </ButtonLink>
      </section>
    );
  }
  return (
    <Empty>
      <EmptyHeader>
        <EmptyTitle>No stories yet</EmptyTitle>
        <EmptyDescription>Your first story starts here.</EmptyDescription>
      </EmptyHeader>
      <ButtonLink size="touch" render={<Link href={NEW_STORY_HREF} />}>
        Begin
      </ButtonLink>
    </Empty>
  );
}
