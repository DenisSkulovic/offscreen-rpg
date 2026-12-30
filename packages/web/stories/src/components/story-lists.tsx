'use client';

import dynamic from 'next/dynamic';
import { useState } from 'react';
import type { StorySummary } from '@offscreen/story-play/schemas';
import { StoryList } from './story-list';

/** Few people rename a story, so the list does not make everybody load the window. */
const RenameStory = dynamic(
  async () => (await import('./rename-story')).RenameStory,
);

interface StoryListsProps {
  ownerTag: string;
  stories: readonly StorySummary[];
}

/**
 * The lists of My stories and the window that renames a story, which is held above them so
 * that it stays when its story moves from one list to the other.
 */
export function StoryLists({ ownerTag, stories }: StoryListsProps) {
  const [renaming, setRenaming] = useState<{
    storyId: string;
    name: string;
    isOpen: boolean;
  }>();
  const handleRename = ({ storyId, title }: StorySummary) => {
    setRenaming({ storyId, name: title, isOpen: true });
  };
  return (
    <>
      <StoryList
        title="Your stories"
        stories={stories.filter(
          ({ state }) => state !== 'being_started' && state !== 'ended',
        )}
        onRename={handleRename}
      />
      <StoryList
        title="Stories being started"
        stories={stories.filter(({ state }) => state === 'being_started')}
        onRename={handleRename}
      />
      <StoryList
        title="Ended stories"
        stories={stories.filter(({ state }) => state === 'ended')}
        onRename={handleRename}
      />
      {renaming && (
        <RenameStory
          key={renaming.storyId}
          ownerTag={ownerTag}
          storyId={renaming.storyId}
          name={
            stories.find(({ storyId }) => storyId === renaming.storyId)
              ?.title ?? renaming.name
          }
          isOpen={renaming.isOpen}
          onClose={() => {
            setRenaming({ ...renaming, isOpen: false });
          }}
        />
      )}
    </>
  );
}
