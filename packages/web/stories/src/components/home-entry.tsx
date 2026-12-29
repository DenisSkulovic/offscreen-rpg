import Link from 'next/link';
import {
  ButtonLink,
  Empty,
  EmptyDescription,
  EmptyHeader,
  EmptyTitle,
} from '@offscreen/design-system';
import { useId } from 'react';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { MY_STORIES_HREF, NEW_STORY_HREF, storyHref } from '../address';
import { HOME_ACTION, STATE_TEXT } from '../story-state';

interface HomeEntryProps {
  stories: readonly StorySummary[];
  /** The server has more than these. */
  hasMore: boolean;
}

/** The one dominant action the read supports: into the only story, My stories or Begin (STW-2). */
export function HomeEntry({ stories, hasMore }: HomeEntryProps) {
  const [only] = stories;
  const stateId = useId();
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
        {only.state !== 'playable' && (
          <p id={stateId}>{STATE_TEXT[only.state]}</p>
        )}
        <ButtonLink
          size="touch"
          aria-describedby={only.state === 'playable' ? undefined : stateId}
          render={<Link href={storyHref(only.storyId)} />}
        >
          {HOME_ACTION[only.state]}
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
