import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { servePost } from '../test/fixtures/api';
import { API, OWNER, problem, STORY } from '../test/fixtures/story';
import { server } from '../test/server';
import { postKeep, postPrompt, storyPromptsOptions } from './prompt-queries';
import { storyRefusalOptions } from './queries';

describe('the Story Prompt of a story that has not begun', () => {
  it('SPW-89 who may not play it is answered with none, and the story is not taken for refused', async () => {
    server.use(http.get(`${API}/prompts`, () => problem(404, 'not_found')));
    const client = scopedQueryClient();
    await expect(
      client.query(storyPromptsOptions(OWNER, STORY)),
    ).resolves.toBeNull();
    expect(
      client.getQueryData(storyRefusalOptions(OWNER, STORY).queryKey),
    ).toBeUndefined();
  });

  it('SPW-92 SPW-99 sends the prompt and the kept setup with the revision each was decided on', async () => {
    const saves = servePost('prompt', () => HttpResponse.json({ revision: 3 }));
    const keeps = servePost('setups/1/keep', () =>
      HttpResponse.json({ setup: 1 }),
    );
    await expect(
      postPrompt(OWNER, STORY, { revision: 2, prompt: 'A tower.' }),
    ).resolves.toEqual({ revision: 3 });
    await postKeep(OWNER, STORY, { setup: 1, revision: 3 });
    expect(saves.map(({ body }) => body)).toEqual([
      { revision: 2, prompt: 'A tower.' },
    ]);
    expect(keeps.map(({ body }) => body)).toEqual([{ revision: 3 }]);
  });
});
