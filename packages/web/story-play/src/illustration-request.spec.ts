import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { server } from '../test/server';
import { API, OWNER, problem, STORY } from '../test/fixtures/story';
import {
  illustrationImagePath,
  postIllustration,
} from './illustration-request';

describe('illustration request', () => {
  it('SPW-45 reads the image with the owner tag in its address', () => {
    expect(illustrationImagePath('a b&c', 's/1', 2)).toBe(
      '/api/stories/s%2F1/passages/2/illustration?owner=a%20b%26c',
    );
  });

  it('SPW-47 sends the maximum once as the owner and accepts only a 202', async () => {
    const sent: unknown[] = [];
    let status = 202;
    server.use(
      http.post(`${API}/passages/1/illustration`, async ({ request }) => {
        sent.push([
          request.headers.get('x-offscreen-owner'),
          await request.json(),
        ]);
        return HttpResponse.json({}, { status });
      }),
    );
    await expect(postIllustration(OWNER, STORY, 1, '40000')).resolves.toEqual(
      {},
    );
    expect(sent).toEqual([[OWNER, { maximum: '40000' }]]);
    status = 200;
    await expect(
      postIllustration(OWNER, STORY, 1, '40000'),
    ).rejects.toMatchObject({ status: 200 });
  });

  it('SPW-47 keeps the code and maximum of a refusal', async () => {
    server.use(
      http.post(`${API}/passages/1/illustration`, () =>
        problem(409, 'maximum_changed', { maximum: '50000' }),
      ),
    );
    await expect(
      postIllustration(OWNER, STORY, 1, '40000'),
    ).rejects.toMatchObject({
      code: 'maximum_changed',
      problem: { maximum: '50000' },
    });
  });
});
