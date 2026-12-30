import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { onlineManager, useQuery } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { held, servePost, serveStory } from '../../test/fixtures/api';
import { clientWithStory, queryWrapper } from '../../test/fixtures/render';
import {
  accepted,
  API,
  OWNER,
  passage,
  problem,
  STORY,
  view,
} from '../../test/fixtures/story';
import { server } from '../../test/server';
import { passagesKey, storyViewOptions } from '../queries';
import { useIllustrationRequest } from './use-illustration-request';

const POST = 'passages/1/illustrations/1';

/** The request beside the story read of its screen, once the story is read. */
async function onScreen(scoped = scopedQueryClient()) {
  const client = await clientWithStory(scoped);
  const { result } = renderHook(
    () => ({
      story: useQuery(storyViewOptions(OWNER, STORY)),
      request: useIllustrationRequest({
        ownerTag: OWNER,
        storyId: STORY,
        passage: 1,
        offer: { number: 1, lastAttempt: null },
      }),
    }),
    { wrapper: queryWrapper(client) },
  );
  return {
    result,
    ask: (times = 1) => {
      act(() => {
        for (let press = 0; press < times; press += 1) {
          result.current.request.ask();
        }
      });
    },
    ends: (status: 'idle' | 'failed') =>
      waitFor(() => {
        expect(result.current.request.status).toBe(status);
      }),
  };
}

describe('useIllustrationRequest', () => {
  it('SPW-74 two presses in the same tick send one request, pending until the story is read again', async () => {
    const reread = held(() => HttpResponse.json(view(passage(1, 'x'))));
    let reads = 0;
    server.use(
      http.get(API, () => {
        reads += 1;
        return reads === 1
          ? HttpResponse.json(view(passage(1, 'x')))
          : reread.respond();
      }),
    );
    const sent = servePost(POST, accepted);
    const client = scopedQueryClient();
    client.setQueryData(passagesKey(OWNER, STORY), 'read before');
    const { result, ask, ends } = await onScreen(client);
    ask(2);
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(result.current.request.status).toBe('pending');
    reread.release();
    await ends('idle');
    expect(client.getQueryState(passagesKey(OWNER, STORY))?.isInvalidated).toBe(
      true,
    );
    expect(sent.map((call) => call.body)).toEqual([{ lastAttempt: null }]);
  });

  it('SPW-74 after a failure everything is read again before it may be asked again, and nothing is sent by itself', async () => {
    const story = serveStory(() => view(passage(1, 'x')));
    const sent = servePost(POST, () => problem(503, 'writing_paused'));
    const { result, ask, ends } = await onScreen();
    ask();
    await ends('failed');
    expect(result.current.request.error).toMatchObject({
      code: 'writing_paused',
    });
    expect(story.reads).toBe(2);
    expect(sent).toHaveLength(1);
    ask();
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    await ends('failed');
  });

  it('SPW-74 asks at once or not at all: nothing waits for the connection', async () => {
    serveStory(() => view(passage(1, 'x')));
    const sent = servePost(POST, accepted);
    const { ask, ends } = await onScreen();
    onlineManager.setOnline(false);
    try {
      ask();
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
    } finally {
      act(() => {
        onlineManager.setOnline(true);
      });
    }
    await ends('idle');
  });

  it('SPW-74 the request ends with the session scope it runs under', async () => {
    serveStory(() => view(passage(1, 'x')));
    const sent = servePost(POST, held(accepted).respond);
    const scope = new AbortController();
    const { ask, ends } = await onScreen(scopedQueryClient(scope.signal));
    ask();
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    scope.abort();
    await ends('failed');
  });
});
