import Link from 'next/link';
import { ArchiveLink } from './archive-link';
import type { StoryView } from '@offscreen/story-play/schemas';

export function StoryHeader({
  storyId,
  ownerTag,
  view,
}: {
  storyId: string;
  ownerTag: string;
  view: StoryView;
}) {
  return (
    <header className="space-y-2">
      <h1 className="text-xl font-semibold wrap-break-word">{view.title}</h1>
      <nav aria-label="Story" className="flex gap-4">
        <Link href={`/stories/${storyId}/history`} className="underline">
          Journal
        </Link>
        <ArchiveLink
          storyId={view.storyId}
          ownerTag={ownerTag}
          passage={view.passage?.number ?? null}
        />
      </nav>
    </header>
  );
}
