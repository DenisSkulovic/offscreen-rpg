import 'server-only';

import { type StoryView, storyViewSchema } from '@offscreen/story-play/schemas';

const REQUEST_TIMEOUT_MS = 10_000;

export type LoadStoryViewInput = {
  /** The internal API origin, resolved by the host. */
  apiOrigin: string;
  /** The incoming cookie header. */
  cookie: string;
  ownerTag: string;
  storyId: string;
};

/**
 * The first render's story read. Anything but a valid 200 is `undefined`: the screen then
 * reads for itself and tells a refusal from an outage.
 */
export async function loadStoryView({
  apiOrigin,
  cookie,
  ownerTag,
  storyId,
}: LoadStoryViewInput): Promise<StoryView | undefined> {
  try {
    const response = await fetch(
      `${apiOrigin}/api/stories/${encodeURIComponent(storyId)}`,
      {
        headers: { cookie, 'X-Offscreen-Owner': ownerTag },
        cache: 'no-store',
        redirect: 'error',
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      },
    );
    if (response.status !== 200) return undefined;
    return storyViewSchema.safeParse(await response.json()).data;
  } catch {
    return undefined;
  }
}
