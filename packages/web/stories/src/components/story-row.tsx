import Link from 'next/link';
import { Badge, Card, CardContent } from '@offscreen/design-system';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { TEXT_LINK } from './link-styles';
import { PHASE_LABELS } from './phase-label';

export function StoryRow({ story }: Readonly<{ story: StorySummary }>) {
  return (
    <Card>
      <CardContent className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 space-y-1 [overflow-wrap:anywhere]">
          <h2 className="font-semibold">{story.title}</h2>
          {story.profileName ? <p>{story.profileName}</p> : null}
          <Badge variant="secondary">{PHASE_LABELS[story.phase]}</Badge>
        </div>
        {story.canRead ? (
          <Link
            className={TEXT_LINK}
            href={`/stories/${story.storyId}`}
            aria-label={`Open ${story.title}`}
          >
            Open
          </Link>
        ) : null}
      </CardContent>
    </Card>
  );
}
