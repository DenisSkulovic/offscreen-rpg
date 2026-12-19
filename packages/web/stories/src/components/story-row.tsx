import Link from 'next/link';
import { Badge, Card, CardContent } from '@offscreen/design-system';
import type { StorySummary } from '@offscreen/story-play/renewal/schemas';
import { TEXT_LINK } from './link-styles';

const STATE_LABEL: Record<StorySummary['state'], string> = {
  being_started: 'Being started',
  opening_failed: 'The opening failed; open it to retry',
  playable: 'Playable',
};

export function StoryRow({ story }: Readonly<{ story: StorySummary }>) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <h3 className="font-semibold">{story.title}</h3>
          {story.profileName ? <p>{story.profileName}</p> : null}
          <Badge variant="secondary">{STATE_LABEL[story.state]}</Badge>
        </div>
        <Link
          className={TEXT_LINK}
          href={`/stories/${story.storyId}`}
          aria-label={`Open ${story.title}`}
        >
          Open
        </Link>
      </CardContent>
    </Card>
  );
}
