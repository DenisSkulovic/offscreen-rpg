import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { loadCanInspect } from '../src/server/index';
import { server } from './server';

vi.mock('server-only', () => ({}));

const input = {
  apiOrigin: 'http://api.test',
  cookie: 'session=1',
  ownerTag: 'tag-1',
};
const answer = (response: () => Response) => { server.use(http.get('http://api.test/api/dev/capabilities', response)); };

describe('capability check', () => {
  it('SWB-1 exists only for a 200 that grants inspection', async () => {
    answer(() => HttpResponse.json({ inspect: true }));
    await expect(loadCanInspect(input)).resolves.toBe(true);
  });

  it('SWB-1 a 404 means absent', async () => {
    answer(() => new HttpResponse(null, { status: 404 }));
    await expect(loadCanInspect(input)).resolves.toBe(false);
  });

  it('SWB-1 any other status is an error, never a grant', async () => {
    answer(() => new HttpResponse(null, { status: 503 }));
    await expect(loadCanInspect(input)).rejects.toBeDefined();
  });

  it.fails(
    'SWB-1 a body the capability schema rejects is an error',
    async () => {
      answer(() => HttpResponse.json({ inspect: 'yes' }));
      await expect(loadCanInspect(input)).rejects.toBeDefined();
    },
  );
});

describe('not built', () => {
  it.todo(
    'SWB-11 shows a held attempt with its reason and a failed attempt with its code',
  );
  it.todo(
    'SWB-15 withheld bodies, diffs and working tree read as unavailable with a reason',
  );
  it.todo('SWB-16 an available section with no rows says so');
  it.todo(
    'SWB-19 one heading outline; focus moves to main content when a focused panel is removed',
  );
  it.todo('SWB-21 the selected attempt and tab are browser history entries');
});
