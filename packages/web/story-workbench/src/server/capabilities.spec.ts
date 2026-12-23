// @vitest-environment node
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { server } from '../../test/server';
import { loadCanInspect } from './capabilities';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'tag-1',
};
const answer = (response: () => Response) => {
  server.use(http.get('http://api.test/api/dev/capabilities', response));
};

describe('capability check', () => {
  it('SWB-1 exists only for a 200 that grants inspection', async () => {
    const asked: (string | null)[] = [];
    server.use(
      http.get('http://api.test/api/dev/capabilities', ({ request }) => {
        asked.push(request.headers.get('cookie'));
        asked.push(...request.headers.values());
        return HttpResponse.json({ inspect: true });
      }),
    );
    await expect(loadCanInspect(input)).resolves.toBe(true);
    expect(asked[0]).toBe('session=1');
    expect(asked).toContain('tag-1');
  });

  it('SWB-1 a 404 means absent', async () => {
    answer(() => new HttpResponse(null, { status: 404 }));
    await expect(loadCanInspect(input)).resolves.toBe(false);
  });

  it('SWB-1 any other status is an error, never a grant', async () => {
    answer(() => new HttpResponse(null, { status: 503 }));
    await expect(loadCanInspect(input)).rejects.toBeDefined();
  });

  it('SWB-1 a body the capability schema rejects is an error', async () => {
    answer(() => HttpResponse.json({ inspect: 'yes' }));
    await expect(loadCanInspect(input)).rejects.toBeDefined();
  });

  it('SWB-1 a body that is not JSON is an error', async () => {
    answer(() => new HttpResponse('inspect', { status: 200 }));
    await expect(loadCanInspect(input)).rejects.toBeDefined();
  });

  it('SWB-1 a 200 that does not grant inspection is absent', async () => {
    answer(() => HttpResponse.json({ inspect: false, hold: false }));
    await expect(loadCanInspect(input)).resolves.toBe(false);
  });
});
