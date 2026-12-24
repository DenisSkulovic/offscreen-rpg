/** Paths shared by the browser fetchers and the server loader, and the status screen's address. */

export const storyListPath = (cursor?: string): string => {
  const query = cursor ? `?${new URLSearchParams({ cursor })}` : '';
  return `/api/stories${query}`;
};

export const startPath = '/api/stories';

export const readStartPath = (clientKey: string): string =>
  `/api/stories/starts/${encodeURIComponent(clientKey)}`;

/** The status screen of the start with this client key. */
export const launchStatusHref = (clientKey: string): string =>
  `/stories/starts/${encodeURIComponent(clientKey)}`;

export const startOfferPath = (mode: string): string =>
  `/api/stories/start-offer?${new URLSearchParams({ mode })}`;
