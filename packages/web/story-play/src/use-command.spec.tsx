import {
  onlineManager,
  type QueryClient,
  useQuery,
} from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { StrictMode } from 'react';
import { describe, expect, it } from 'vitest';
import { held, servePost, serveStory } from '../test/fixtures/api';
import { queryClient, queryWrapper } from '../test/fixtures/render';
import {
  accepted,
  API,
  OWNER,
  passage,
  problem,
  RECORD,
  STORY,
  uuid,
  view,
} from '../test/fixtures/story';
import { breakStorage } from '../test/fixtures/storage';
import { server } from '../test/server';
import { type CommandBody, storyKeys, storyViewOptions } from './queries';
import { useCommand } from './use-command';

const CHOICE = 'passages/1/choice';
const choose: CommandBody = {
  kind: 'choose',
  passage: 1,
  option: 1,
  maximum: '12000',
};
const record = JSON.stringify({ storyId: STORY, command: choose });
const first = view(passage(1, 'The tide is out.'));
const admitted = view(passage(1, 'The tide is out.'), {
  continuation: { state: 'writing', activity: 'drafting' },
});

const stored = () => window.sessionStorage.getItem(RECORD);

/** The command beside the story read a screen holds, in StrictMode, once the story is read. */
async function commandOnScreen(scope?: AbortSignal) {
  const client = queryClient(scope);
  const QueryWrapper = queryWrapper(client);
  const { result } = renderHook(
    () => {
      const story = useQuery(storyViewOptions(OWNER, STORY));
      const shown = story.data?.kind === 'story' ? story.data.view : undefined;
      return {
        story: story.data,
        command: useCommand({ storyId: STORY, ownerTag: OWNER, view: shown }),
      };
    },
    {
      wrapper: ({ children }) => (
        <StrictMode>
          <QueryWrapper>{children}</QueryWrapper>
        </StrictMode>
      ),
    },
  );
  await waitFor(() => {
    expect(result.current.story).toBeDefined();
  });
  return { result, client };
}

type Screen = Awaited<ReturnType<typeof commandOnScreen>>['result'];

function send(result: Screen) {
  act(() => {
    result.current.command.send(choose);
  });
}

function check(result: Screen) {
  act(() => {
    result.current.command.checkStatus();
  });
}

const settled = (result: Screen) =>
  waitFor(() => {
    expect(result.current.command.sending).toBe(false);
    expect(result.current.command.checking).toBe(false);
  });

/** Waits for the one command to have ended so, however quickly it did. */
const ended = (client: QueryClient, status: 'success' | 'error') =>
  waitFor(() => {
    expect(client.getMutationCache().getAll()[0]?.state.status).toBe(status);
  });

async function lostSend(result: Screen) {
  send(result);
  await waitFor(() => {
    expect(result.current.command.notice).toEqual({ code: 'stillUnknown' });
  });
}

describe('useCommand: sending', () => {
  it('SPW-6 SPW-8 SPW-9 records the choice, sends it once, and stays blocked until the story is read again', async () => {
    const reread = held(() => HttpResponse.json(admitted));
    let reads = 0;
    server.use(
      http.get(API, () => {
        reads += 1;
        return reads === 1 ? HttpResponse.json(first) : reread.respond();
      }),
    );
    const sent = servePost(CHOICE, accepted);
    const { result } = await commandOnScreen();
    expect(result.current.command.blocked).toBe(false);
    send(result);
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(sent).toEqual([
      {
        url: `${API}/${CHOICE}`,
        body: { option: 1, maximum: '12000' },
        stored: record,
      },
    ]);
    expect(stored()).toBeNull();
    expect(result.current.command.sending).toBe(true);
    expect(result.current.command.blocked).toBe(true);
    reread.release();
    await settled(result);
    expect(result.current.command.blocked).toBe(false);
    expect(result.current.command.notice).toBeNull();
    send(result);
    await waitFor(() => {
      expect(sent).toHaveLength(2);
    });
    await settled(result);
  });

  it('SPW-8 sends once for a double click', async () => {
    serveStory(() => first);
    const answer = held(accepted);
    const sent = servePost(CHOICE, answer.respond);
    const { result, client } = await commandOnScreen();
    act(() => {
      result.current.command.send(choose);
      result.current.command.send(choose);
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    // The second click started nothing, so the first is still the one on the screen.
    expect(client.getMutationCache().getAll()).toHaveLength(1);
    expect(result.current.command.sending).toBe(true);
    answer.release();
    await settled(result);
    expect(sent).toHaveLength(1);
  });

  it('SPW-8 a choice is sent at once or not at all: nothing waits for the connection', async () => {
    serveStory(() => first);
    const sent = servePost(CHOICE, accepted);
    const { result } = await commandOnScreen();
    onlineManager.setOnline(false);
    try {
      send(result);
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
    } finally {
      act(() => {
        onlineManager.setOnline(true);
      });
    }
    await settled(result);
    expect(sent).toHaveLength(1);
  });

  it('SPW-8 a second screen of the tab sends nothing while the first has a command out', async () => {
    serveStory(() => first);
    const answer = held(accepted);
    const sent = servePost(CHOICE, answer.respond);
    const { result, client } = await commandOnScreen();
    // Rendered apart, so only the record tells it what the first screen did.
    const other = renderHook(
      () => useCommand({ storyId: STORY, ownerTag: OWNER }),
      { wrapper: queryWrapper(client) },
    );
    act(() => {
      result.current.command.send(choose);
      other.result.current.send(choose);
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(other.result.current.blocked).toBe(true);
    expect(other.result.current.pointer).toEqual(JSON.parse(record));
    answer.release();
    await settled(result);
    expect(sent).toHaveLength(1);
    await waitFor(() => {
      expect(other.result.current.blocked).toBe(false);
    });
  });

  it('SPW-8 SPW-12 after a reload the record blocks, and nothing is sent again', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => first);
    const sent = servePost(CHOICE, accepted);
    const { result } = await commandOnScreen();
    expect(result.current.command.pointer).toEqual(JSON.parse(record));
    expect(result.current.command.blocked).toBe(true);
    send(result);
    expect(result.current.command.sending).toBe(false);
    expect(sent).toHaveLength(0);
    expect(stored()).toBe(record);
  });

  it('SPW-9 sends nothing when the record cannot be written', async () => {
    serveStory(() => first);
    const sent = servePost(CHOICE, accepted);
    breakStorage('setItem');
    const { result } = await commandOnScreen();
    send(result);
    await waitFor(() => {
      expect(result.current.command.notice).toEqual({
        code: 'storageUnavailable',
      });
    });
    expect(sent).toHaveLength(0);
  });

  it.each([
    [
      'storage that cannot be read',
      () => {
        breakStorage('getItem');
      },
    ],
    [
      'a record that cannot be parsed',
      () => {
        window.sessionStorage.setItem(RECORD, '{not json');
      },
    ],
  ])('SPW-10 %s blocks every control and sends nothing', async (_name, set) => {
    set();
    const story = serveStory(() => first);
    const sent = servePost(CHOICE, accepted);
    const { result, client } = await commandOnScreen();
    expect(result.current.command.unreadable).toBe(true);
    expect(result.current.command.blocked).toBe(true);
    expect(result.current.command.pointer).toBeNull();
    send(result);
    check(result);
    expect(client.getMutationCache().getAll()).toHaveLength(0);
    expect(sent).toHaveLength(0);
    expect(story.reads).toBe(1);
  });

  it('SPW-24 sends nothing for a story this session has been refused', async () => {
    serveStory(() => problem(404, 'not_found'));
    const sent = servePost(CHOICE, accepted);
    const { result } = await commandOnScreen();
    send(result);
    await waitFor(() => {
      expect(result.current.command.notice).toEqual({ code: 'refused' });
    });
    expect(sent).toHaveLength(0);
    expect(stored()).toBeNull();
  });

  it('SPW-7 SPW-13 a refusal clears the record, then reads the story, then answers', async () => {
    const reread = held(() => HttpResponse.json(first));
    let reads = 0;
    server.use(
      http.get(API, () => {
        reads += 1;
        return reads === 1 ? HttpResponse.json(first) : reread.respond();
      }),
    );
    servePost(CHOICE, () =>
      problem(409, 'maximum_changed', { maximum: '20000' }),
    );
    const { result } = await commandOnScreen();
    send(result);
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    expect(stored()).toBeNull();
    expect(result.current.command.notice).toBeNull();
    expect(result.current.command.blocked).toBe(true);
    reread.release();
    await waitFor(() => {
      expect(result.current.command.notice).toEqual({
        code: 'maximumChanged',
        maximum: '20000',
      });
    });
    expect(result.current.command.blocked).toBe(false);
  });
});

describe('useCommand: an unknown outcome', () => {
  it('SPW-12 SPW-13 keeps the record after a lost response, reads the story once and never resends', async () => {
    const story = serveStory(() => first);
    const sent = servePost(CHOICE, () => HttpResponse.error());
    const { result } = await commandOnScreen();
    await lostSend(result);
    expect(story.reads).toBe(2);
    expect(sent).toHaveLength(1);
    expect(stored()).toBe(record);
    expect(result.current.command.blocked).toBe(true);
  });

  it('SPW-12 SPW-13 a failure the API does not publish as made before admission is unknown too', async () => {
    serveStory(() => first);
    servePost(CHOICE, () => problem(500, 'out_of_date'));
    const { result } = await commandOnScreen();
    await lostSend(result);
    expect(stored()).toBe(record);
  });

  it('SPW-12 clears the record at once when that one read shows the choice admitted', async () => {
    let shown = first;
    serveStory(() => shown);
    servePost(CHOICE, () => {
      shown = admitted;
      return HttpResponse.error();
    });
    const { result } = await commandOnScreen();
    send(result);
    await waitFor(() => {
      expect(result.current.story).toEqual({ kind: 'story', view: admitted });
    });
    await settled(result);
    expect(stored()).toBeNull();
    expect(result.current.command.notice).toBeNull();
  });

  it('SPW-12 keeps the record and says so when the story cannot be read either', async () => {
    let answer = () => HttpResponse.json(first) as Response;
    serveStory(() => answer());
    servePost(CHOICE, () => {
      answer = () => problem(400, 'invalid_request');
      return HttpResponse.error();
    });
    const { result } = await commandOnScreen();
    await lostSend(result);
    expect(stored()).toBe(record);
  });

  it('SPW-8 a session refusal of the command keeps the record and reads nothing', async () => {
    const story = serveStory(() => first);
    servePost(CHOICE, () => problem(401, 'unauthenticated'));
    const { result, client } = await commandOnScreen();
    send(result);
    await ended(client, 'error');
    await settled(result);
    expect(stored()).toBe(record);
    expect(result.current.command.notice).toBeNull();
    expect(story.reads).toBe(1);
  });

  it('SPW-8 sends and records nothing once the session scope is over', async () => {
    serveStory(() => first);
    const sent = servePost(CHOICE, accepted);
    const { result, client } = await commandOnScreen(AbortSignal.abort());
    send(result);
    await ended(client, 'success');
    await settled(result);
    expect(sent).toHaveLength(0);
    expect(stored()).toBeNull();
    expect(result.current.command.notice).toBeNull();
  });

  it('SPW-12 a session that ends midway leaves the record for a later check, and reads nothing', async () => {
    const story = serveStory(() => first);
    const scope = new AbortController();
    const answer = held(() => HttpResponse.error());
    const sent = servePost(CHOICE, answer.respond);
    const { result } = await commandOnScreen(scope.signal);
    send(result);
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    scope.abort();
    answer.release();
    await settled(result);
    expect(stored()).toBe(record);
    expect(result.current.command.notice).toBeNull();
    expect(story.reads).toBe(1);
  });
});

describe('useCommand: resolving a record', () => {
  it('SPW-12 clears a record the story read shows resolved', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => admitted);
    const { result } = await commandOnScreen();
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(result.current.command.blocked).toBe(false);
  });

  it('SPW-12 checking reads the story now, not a read already under way', async () => {
    window.sessionStorage.setItem(RECORD, record);
    const older = held(() => HttpResponse.json(first));
    let reads = 0;
    server.use(
      http.get(API, () => {
        reads += 1;
        if (reads === 2) {
          return older.respond();
        }
        return HttpResponse.json(reads === 1 ? first : admitted);
      }),
    );
    const { result, client } = await commandOnScreen();
    act(() => {
      client
        .invalidateQueries({ queryKey: storyKeys.story(OWNER, STORY) })
        .catch(() => undefined);
    });
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    check(result);
    expect(result.current.command.blocked).toBe(true);
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(reads).toBe(3);
    expect(result.current.command.notice).toBeNull();
    older.release();
  });

  it.each([
    ['a view that proves nothing', () => HttpResponse.json(first)],
    ['a failed read', () => problem(400, 'invalid_request')],
  ])('SPW-12 checking with %s keeps the record', async (_name, answer) => {
    window.sessionStorage.setItem(RECORD, record);
    let next: () => Response = () => HttpResponse.json(first);
    serveStory(() => next());
    const { result } = await commandOnScreen();
    next = answer;
    check(result);
    await waitFor(() => {
      expect(result.current.command.notice).toEqual({ code: 'stillUnknown' });
    });
    expect(stored()).toBe(record);
  });

  it('SPW-12 a check replaces the notice of the send', async () => {
    let shown = first;
    serveStory(() => shown);
    const sent = servePost(CHOICE, () => HttpResponse.error());
    const { result } = await commandOnScreen();
    await lostSend(result);
    shown = view(passage(2, 'The tide returns.'));
    check(result);
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    await settled(result);
    expect(result.current.command.notice).toBeNull();
    expect(sent).toHaveLength(1);
  });

  it('SPW-12 a new send replaces the notice of an earlier check', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => first);
    servePost(CHOICE, accepted);
    const { result, client } = await commandOnScreen();
    check(result);
    await waitFor(() => {
      expect(result.current.command.notice).toEqual({ code: 'stillUnknown' });
    });
    window.sessionStorage.removeItem(RECORD);
    send(result);
    await waitFor(() => {
      expect(
        client
          .getMutationCache()
          .getAll()
          .map((mutation) => mutation.state.status),
      ).toEqual(['success', 'success']);
    });
    await settled(result);
    expect(result.current.command.notice).toBeNull();
  });

  it('SPW-12 a retry is resolved once its failed attempt is no longer the one shown', async () => {
    const failed = view(null, {
      continuation: {
        state: 'failed',
        reason: 'deadline',
        retry: { attemptId: uuid(8), maximum: '15000' },
      },
    });
    let shown = failed;
    serveStory(() => shown);
    servePost(`attempts/${uuid(8)}/retry`, () => HttpResponse.error());
    const { result } = await commandOnScreen();
    act(() => {
      result.current.command.send({
        kind: 'retry',
        attemptId: uuid(8),
        maximum: '15000',
      });
    });
    await waitFor(() => {
      expect(result.current.command.notice).toEqual({ code: 'stillUnknown' });
    });
    shown = view(null, {
      continuation: { state: 'writing', activity: 'drafting' },
    });
    check(result);
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
  });
});
