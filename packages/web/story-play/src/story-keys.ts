export const storyKeys = {
  story: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'view'] as const,
  passages: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story', storyId, 'passages'] as const,
  /** Outlives the story snapshot, so it sits outside the `story` prefix. */
  refusal: (ownerTag: string, storyId: string) =>
    [ownerTag, 'story-refusal', storyId] as const,
};
