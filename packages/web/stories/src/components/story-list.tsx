import type { StorySummary } from '@offscreen/story-play/schemas';
import { StoryRow } from './story-row';

export function StoryList({
  title,
  stories,
}: Readonly<{ title: string; stories: StorySummary[] }>) {
  if (stories.length === 0) {
    return null;
  }
  return (
    <section aria-label={title} className="space-y-3">
      <h2 className="text-lg font-semibold">{title}</h2>
      <ul className="space-y-3">
        {stories.map((story) => (
          <li key={story.storyId}>
            <StoryRow story={story} />
          </li>
        ))}
      </ul>
    </section>
  );
}
