/** The scope a story manages its Library in (STY-72). */
export function toStoryScope(storyId: string): string {
  return `story:${storyId}`;
}
