import { afterEach, describe, expect, it, vi } from 'vitest';
import { signedIn } from '../../../../../test/fixtures/session-answers';
import WorkbenchPage from './page.dev';

vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(new Headers({ cookie: 'session=s' })),
}));

const STORY = '00000000-0000-4000-8000-000000000001';

/** The API for this request: the session, then the capability answer. Records every path read. */
function api(capabilities: () => Response) {
  const read: string[] = [];
  vi.stubGlobal('fetch', (input: string | URL | Request) => {
    const url = new URL(input instanceof Request ? input.url : input);
    read.push(url.pathname);
    return Promise.resolve(
      url.pathname === '/api/me' ? signedIn() : capabilities(),
    );
  });
  vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
  return read;
}

describe('workbench page', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it('WEB-62 a person who may not inspect gets not found, nothing of the story, and no inspection read', async () => {
    for (const capabilities of [
      () => Response.json({ inspect: false }),
      () => Response.json({ error: 'not_found' }, { status: 404 }),
    ]) {
      const read = api(capabilities);
      // The 404 that renders the not-found page (WEB-3); no element, so no screen is mounted.
      await expect(
        WorkbenchPage({ params: Promise.resolve({ storyId: STORY }) }),
      ).rejects.toMatchObject({ digest: 'NEXT_HTTP_ERROR_FALLBACK;404' });
      expect(read).toContain('/api/dev/capabilities');
      expect(
        read.filter((path) => path.startsWith('/api/dev/stories')),
      ).toEqual([]);
    }
  });
});
