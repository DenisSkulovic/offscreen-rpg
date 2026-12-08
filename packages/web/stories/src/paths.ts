/** Paths shared by the browser fetchers and the server loader. */

export const homePath = '/api/stories/home';

export const storyListPath = (cursor?: string): string => {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
  return `/api/stories${query}`;
};

export const launchPath = (launchId: string): string =>
  `/api/stories/launches/${encodeURIComponent(launchId)}`;
