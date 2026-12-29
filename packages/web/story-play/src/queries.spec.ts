import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { QueryObserver } from '@tanstack/react-query';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { held, servePost, serveStory } from '../test/fixtures/api';
import {
  accepted,
  API,
  OWNER,
  passage,
  problem,
  STORY,
  uuid,
  view,
} from '../test/fixtures/story';
import { server } from '../test/server';
import {
  archiveAvailableOptions,
  illustrationImagePath,
  passageOptions,
  passagePagesOptions,
  passagesKey,
  postCommand,
  postIllustration,
  storyRefusalOptions,
  storyViewOptions,
} from './queries';

const first = view(passage(1, 'The tide is out.'));
const options = () => storyViewOptions(OWNER, STORY);
const storyKey = options().queryKey;
const historyKey = passagesKey(OWNER, STORY);
const refusalKey = storyRefusalOptions(OWNER, STORY).queryKey;

describe('story queries', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('SPW-24 reads the story as the owner, under keys of that session', async () => {
    let owner: string | null = null;
    server.use(
      http.get(API, ({ request }) => {
        owner = request.headers.get('x-offscreen-owner');
        return HttpResponse.json(first);
      }),
    );
    await expect(scopedQueryClient().query(options())).resolves.toEqual({
      kind: 'story',
      view: first,
    });
    expect(owner).toBe(OWNER);
    expect(storyKey).toEqual(['story-play', OWNER, 'view', STORY]);
    expect(historyKey).toEqual(['story-play', OWNER, 'passages', STORY]);
  });

  it('SPW-24 SPW-62 a refused story drops its history and stays refused however long ago it was left, until it is read again', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let answer: Response | undefined = problem(404, 'not_found');
    serveStory(() => answer ?? first);
    const client = scopedQueryClient();
    client.setQueryData(historyKey, ['old history']);
    await expect(client.query(options())).resolves.toEqual({
      kind: 'refused',
    });
    expect(client.getQueryData(historyKey)).toBeUndefined();
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(client.getQueryData(refusalKey)).toBe(true);
    answer = undefined;
    await client.query({ ...options(), staleTime: 0 });
    expect(client.getQueryData(refusalKey)).toBe(false);
    expect(client.getQueryData(storyKey)).toEqual({
      kind: 'story',
      view: first,
    });
  });

  it('SPW-24 SPW-89 a refused story drops the Story Prompts that were read of it', async () => {
    serveStory(() => problem(404, 'not_found'));
    const client = scopedQueryClient();
    client.setQueryData([...storyKey, 'prompts'], { private: 'text' });
    await client.query(options());
    expect(client.getQueryData([...storyKey, 'prompts'])).toBeUndefined();
  });

  it('SPW-62 a story read before and refused later stays refused just as long', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    serveStory(() => first);
    const client = scopedQueryClient();
    await client.query(options());
    serveStory(() => problem(404, 'not_found'));
    await client.query({ ...options(), staleTime: 0 });
    await vi.advanceTimersByTimeAsync(3_600_000);
    expect(client.getQueryData(refusalKey)).toBe(true);
  });

  it('SPW-63 an outage is retried once and stays an error', async () => {
    const story = serveStory(() => problem(503, 'unavailable'));
    const client = scopedQueryClient();
    await expect(client.query(options())).rejects.toMatchObject({
      status: 503,
    });
    expect(story.reads).toBe(2);
  });

  it('SPW-40 an older read never replaces what a newer one showed, even if it answers', async () => {
    const older = held(() => HttpResponse.json(first));
    let calls = 0;
    server.use(
      http.get(API, () => {
        calls += 1;
        return calls === 1
          ? older.respond()
          : HttpResponse.json(view(passage(2, 'Newer.')));
      }),
    );
    const client = scopedQueryClient();
    const stale = client.query(options()).catch(() => undefined);
    await expect.poll(() => calls).toBe(1);
    await client.cancelQueries({ queryKey: storyKey });
    await client.query({ ...options(), staleTime: 0 });
    older.release();
    await stale;
    // Asked later and answered later: when this one is read, the older answer has arrived too.
    server.use(
      http.get(`${API}/passages/1`, () =>
        HttpResponse.json(passage(1, 'Later.')),
      ),
    );
    await client.query(passageOptions(OWNER, STORY, 1));
    expect(client.getQueryData(storyKey)).toMatchObject({
      view: { passage: { number: 2 } },
    });
  });

  it('SPW-28 reads older passages from the cursor the server sent', async () => {
    const asked: (string | null)[] = [];
    server.use(
      http.get(`${API}/passages`, ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        asked.push(cursor);
        return HttpResponse.json({
          items: [],
          ...(cursor === null && { next: 'c/1' }),
        });
      }),
    );
    const client = scopedQueryClient();
    const read = await client.infiniteQuery({
      ...passagePagesOptions(OWNER, STORY),
      pages: 3,
    });
    expect(asked).toEqual([null, 'c/1']);
    expect(read.pages).toHaveLength(2);
  });

  it('SPW-24 a refused history refuses the whole story and cancels its read', async () => {
    server.use(http.get(`${API}/passages`, () => problem(404, 'not_found')));
    const older = held(() => HttpResponse.json(first));
    let reads = 0;
    server.use(
      http.get(API, () => {
        reads += 1;
        return older.respond();
      }),
    );
    const client = scopedQueryClient();
    const story = client.query(options()).catch(() => undefined);
    await expect.poll(() => reads).toBe(1);
    // Dropping the history cancels the very read that found the refusal.
    await client
      .infiniteQuery(passagePagesOptions(OWNER, STORY))
      .catch(() => undefined);
    older.release();
    await story;
    expect(client.getQueryData(historyKey)).toBeUndefined();
    expect(client.getQueryData(storyKey)).toEqual({ kind: 'refused' });
  });

  it('SPW-64 a missing single passage says nothing about the story', async () => {
    server.use(http.get(`${API}/passages/7`, () => problem(404, 'not_found')));
    const client = scopedQueryClient();
    await expect(
      client.query(passageOptions(OWNER, STORY, 7)),
    ).resolves.toEqual({ kind: 'refused' });
    expect(client.getQueryData(storyKey)).toBeUndefined();
  });

  it('SPW-63 a passage that fails to read stays an error', async () => {
    server.use(http.get(`${API}/passages/1`, () => problem(400, 'bad')));
    const client = scopedQueryClient();
    await expect(
      client.query(passageOptions(OWNER, STORY, 1)),
    ).rejects.toMatchObject({ status: 400 });
  });

  it('SPW-5 SPW-8 sends a choice and a retry to their own addresses, once each', async () => {
    const chose = servePost('passages/3/choice', accepted);
    const retried = servePost(`attempts/${uuid(8)}/retry`, accepted);
    await postCommand(OWNER, STORY, {
      kind: 'choose',
      passage: 3,
      option: 1,
      maximum: '12000',
    });
    await postCommand(OWNER, STORY, {
      kind: 'retry',
      attemptId: uuid(8),
      maximum: '15000',
    });
    expect(chose.map((call) => call.body)).toEqual([
      { option: 1, maximum: '12000' },
    ]);
    expect(retried.map((call) => call.body)).toEqual([{ maximum: '15000' }]);
  });

  it('SPW-58 only a 202 acknowledges a command', async () => {
    servePost('passages/1/choice', () => HttpResponse.json({}));
    await expect(
      postCommand(OWNER, STORY, {
        kind: 'choose',
        passage: 1,
        option: 0,
        maximum: '1',
      }),
    ).rejects.toMatchObject({ status: 200 });
  });

  it('SPW-4 asks for the archive only once there is a passage, and only once', async () => {
    let asked = 0;
    server.use(
      http.get(`${API}/passages/2/library`, () => {
        asked += 1;
        return problem(503, 'unavailable');
      }),
    );
    const client = scopedQueryClient();
    const before = new QueryObserver(
      client,
      archiveAvailableOptions(OWNER, STORY, null),
    );
    const stop = before.subscribe(() => undefined);
    expect(before.getCurrentResult().fetchStatus).toBe('idle');
    stop();
    await expect(
      client.query(archiveAvailableOptions(OWNER, STORY, 2)),
    ).rejects.toMatchObject({ status: 503 });
    expect(asked).toBe(1);
  });

  it('SPW-83 reads the image with the owner tag in its address', () => {
    expect(illustrationImagePath('a b&c', 's/1', 2)).toBe(
      '/api/stories/s%2F1/passages/2/illustration?owner=a%20b%26c',
    );
  });

  it('SPW-74 asks for an illustration with the maximum, and accepts only a 202', async () => {
    let status = 202;
    const sent = servePost('passages/1/illustration', () =>
      HttpResponse.json({}, { status }),
    );
    const request = {
      ownerTag: OWNER,
      storyId: STORY,
      passage: 1,
      maximum: '40000',
    };
    await expect(postIllustration(request)).resolves.toEqual({});
    expect(sent.map((call) => call.body)).toEqual([{ maximum: '40000' }]);
    status = 200;
    await expect(postIllustration(request)).rejects.toMatchObject({ status });
  });
});
