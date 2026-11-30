/**
 * Positive-control fixture (NEXT-E1-15 T03). Must lint clean: the versioned
 * prefix, native OAuth public paths and pure @offscreen/game leaves are legal.
 */
import { WEB_V1_PREFIX } from '@/src/shared/api/web-transport';
import { defaultWorldTimeDefinition } from '@offscreen/game/calendar';

export async function allowedBrowserCalls(storyId: string) {
  await fetch(`/api/web/v1/stories/${storyId}`);
  await fetch('/api/auth/sign-in/social', { method: 'POST' });
  await fetch(`${WEB_V1_PREFIX}/stories`);
  return [new EventSource(`/api/web/v1/stories/${storyId}/updates`), defaultWorldTimeDefinition];
}
