import Link from 'next/link';
import { useId } from 'react';
import { Button, Card, CardContent, TextLink } from '@offscreen/design-system';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { storyHref } from '../address';
import { STATE_TEXT } from '../story-state';

interface StoryListProps {
  title: string;
  stories: readonly StorySummary[];
  /** Asked of a story that the person may rename. */
  onRename: (story: StorySummary) => void;
}

export function StoryList({ title, stories, onRename }: StoryListProps) {
  if (stories.length === 0) {
    return null;
  }
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="space-y-3">
        {stories.map((story) => (
          <li key={story.storyId}>
            <StoryRow story={story} onRename={onRename} />
          </li>
        ))}
      </ul>
    </section>
  );
}

function StoryRow({
  story,
  onRename,
}: {
  story: StorySummary;
  onRename: (story: StorySummary) => void;
}) {
  const stateId = useId();
  const action = story.state === 'ended' ? 'Read' : 'Open';
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1 wrap-anywhere">
          <h3 dir="auto" className="font-semibold">
            {story.title}
          </h3>
          <p dir="auto">{story.profileName}</p>
          <p id={stateId} className="text-sm text-muted-foreground">
            {STATE_TEXT[story.state]}
            {story.state === 'opening_failed' &&
              ' Open the story to try again.'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          {story.mayRename && (
            <Button
              variant="outline"
              size="touch"
              aria-haspopup="dialog"
              aria-label={`Rename ${story.title}`}
              onClick={() => {
                onRename(story);
              }}
            >
              Rename
            </Button>
          )}
          <TextLink
            aria-label={`${action} ${story.title}`}
            aria-describedby={stateId}
            render={<Link href={storyHref(story.storyId)} prefetch={false} />}
          >
            {action}
          </TextLink>
        </div>
      </CardContent>
    </Card>
  );
}
