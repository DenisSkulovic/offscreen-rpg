'use client';

import { useState } from 'react';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { STATE_TEXT } from '../story-state';

const statesOf = (stories: readonly StorySummary[]) =>
  stories.map(({ storyId, state }) => [storyId, state] as const);

/** Says politely which stories a later read found in another state (STW-141). */
export function StoryNews({ stories }: { stories: readonly StorySummary[] }) {
  const [seen, setSeen] = useState(() => new Map(statesOf(stories)));
  const [news, setNews] = useState({ words: '', count: 0 });
  if (stories.some(({ storyId, state }) => seen.get(storyId) !== state)) {
    const changed = stories.filter(
      ({ storyId, state }) => seen.has(storyId) && seen.get(storyId) !== state,
    );
    setSeen(new Map([...seen, ...statesOf(stories)]));
    // A story that is only new to the list, as with a further page, is no change.
    if (changed.length > 0) {
      const words = changed
        .map(({ title, state }) => `${title}: ${STATE_TEXT[state]}`)
        .join(' ');
      setNews({ words, count: news.count + 1 });
    }
  }
  return (
    <p aria-live="polite" aria-atomic="true" dir="auto" className="sr-only">
      {/* A new node with the same words is announced again. */}
      <span key={news.count}>{news.words}</span>
    </p>
  );
}
