/** The pages a stories screen links to. */

export const NEW_STORY_HREF = '/stories/new';
export const MY_STORIES_HREF = '/stories';

export const storyHref = (storyId: string): string =>
  `/stories/${encodeURIComponent(storyId)}`;

/** The status screen of the start with this client key. */
export const launchStatusHref = (clientKey: string): string =>
  `/stories/starts/${encodeURIComponent(clientKey)}`;
