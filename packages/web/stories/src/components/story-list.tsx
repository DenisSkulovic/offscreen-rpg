import Link from 'next/link';
import {
  Badge,
  Button,
  Card,
  CardContent,
  TextLink,
} from '@offscreen/design-system';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { storyHref } from '../address';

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

const STATE_LABEL: Record<StorySummary['state'], string> = {
  being_started: 'Being started',
  opening_failed: 'The opening failed; open it to retry',
  playable: 'Playable',
  being_set_up: 'Being set up',
  set_up: 'Set up',
  setup_failed: 'The setup failed',
};

function StoryRow({
  story,
  onRename,
}: {
  story: StorySummary;
  onRename: (story: StorySummary) => void;
}) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1 wrap-anywhere">
          <h3 dir="auto" className="font-semibold">
            {story.title}
          </h3>
          <p dir="auto">{story.profileName}</p>
          <Badge variant="secondary">{STATE_LABEL[story.state]}</Badge>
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
            aria-label={`Open ${story.title}`}
            render={<Link href={storyHref(story.storyId)} prefetch={false} />}
          >
            Open
          </TextLink>
        </div>
      </CardContent>
    </Card>
  );
}
