import { scopedQueryClient } from '@offscreen/authn-web/testing';
import {
  onlineManager,
  type QueryClient,
  useQuery,
} from '@tanstack/react-query';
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
  RECORD,
  STORY,
  uuid,
  view,
} from '../../test/fixtures/story';
import { breakStorage } from '../../test/fixtures/storage';
import { server } from '../../test/server';
import { type CommandBody, storyViewOptions } from '../queries';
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

/** The command beside the story read a screen holds, once the story is read. */
async function commandOnScreen(scope?: AbortSignal) {
  const client = await clientWithStory(scopedQueryClient(scope));
  const { result } = renderHook(
    () => {
      const story = useQuery(storyViewOptions(OWNER, STORY));
      return {
        story: story.data,
        command: useCommand({
          storyId: STORY,
          ownerTag: OWNER,
          story: story.data,
        }),
      };
    },
    {
      wrapper: queryWrapper(client),
    },
  );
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

/** As a hint of the change stream does. */
const readAgain = (client: QueryClient) =>
  act(() =>
    client.invalidateQueries({
      queryKey: storyViewOptions(OWNER, STORY).queryKey,
    }),
  );

const settled = (result: Screen) =>
  waitFor(() => {
    expect(['sending', 'checking']).not.toContain(
      result.current.command.status,
    );
  });

/** Waits for the one command to have ended so, however quickly it did. */
const ended = (client: QueryClient, status: 'success' | 'error') =>
  waitFor(() => {
    expect(client.getMutationCache().getAll()[0]?.state.status).toBe(status);
  });

async function lostSend(result: Screen) {
  send(result);
  await waitFor(() => {
    expect(result.current.command.notice).toBe('stillUnknown');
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
    expect(result.current.command.status).toBe('idle');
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
    expect(result.current.command).toMatchObject({
      status: 'sending',
      pressed: choose,
    });
    reread.release();
    await settled(result);
    expect(result.current.command.status).toBe('idle');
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
    expect(result.current.command.status).toBe('sending');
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
    expect(other.result.current.status).toBe('unconfirmed');
    answer.release();
    await settled(result);
    expect(sent).toHaveLength(1);
    await waitFor(() => {
      expect(other.result.current.status).toBe('idle');
    });
  });

  it('SPW-8 SPW-12 after a reload the record blocks, and nothing is sent again', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => first);
    const sent = servePost(CHOICE, accepted);
    const { result } = await commandOnScreen();
    expect(result.current.command.status).toBe('unconfirmed');
    send(result);
    expect(result.current.command.status).toBe('unconfirmed');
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
      expect(result.current.command.notice).toBe('storageUnavailable');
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
    expect(result.current.command.status).toBe('unreadable');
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
      expect(result.current.command.notice).toBe('refused');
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
    expect(result.current.command.status).toBe('sending');
    reread.release();
    await waitFor(() => {
      expect(result.current.command.notice).toBe('maximumChanged');
    });
    expect(result.current.command.status).toBe('idle');
  });
});

describe('useCommand: a refusal', () => {
  it('SPW-16 goes once the story has moved on from what it was about', async () => {
    let shown = first;
    serveStory(() => shown);
    servePost(CHOICE, () => problem(409, 'maximum_changed'));
    const { result, client } = await commandOnScreen();
    send(result);
    await waitFor(() => {
      expect(result.current.command.notice).toBe('maximumChanged');
    });
    await readAgain(client);
    expect(result.current.command.notice).toBe('maximumChanged');
    shown = admitted;
    await readAgain(client);
    await waitFor(() => {
      expect(result.current.command.notice).toBeNull();
    });
  });

  it('SPW-23 that names a story already moved on stays beside what is there now', async () => {
    let shown = first;
    serveStory(() => shown);
    servePost(CHOICE, () => {
      shown = view(passage(2, 'The tide returns.'));
      return problem(409, 'out_of_date');
    });
    const { result } = await commandOnScreen();
    send(result);
    await waitFor(() => {
      expect(result.current.command.notice).toBe('movedOn');
    });
    expect(result.current.story).toMatchObject({
      view: { passage: { number: 2 } },
    });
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
    expect(result.current.command.status).toBe('unconfirmed');
  });

  it('SPW-12 says so no longer once a later read of the story resolved it', async () => {
    let shown = first;
    serveStory(() => shown);
    servePost(CHOICE, () => HttpResponse.error());
    const { result, client } = await commandOnScreen();
    await lostSend(result);
    shown = admitted;
    await readAgain(client);
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(result.current.command.notice).toBeNull();
    expect(result.current.command.status).toBe('idle');
  });

  it('SPW-12 SPW-13 a failure the API does not publish as made before admission is unknown too', async () => {
    serveStory(() => first);
    servePost(CHOICE, () => problem(500, 'out_of_date'));
    const { result } = await commandOnScreen();
    await lostSend(result);
    expect(stored()).toBe(record);
  });

  it('SPW-58 clears the record at once when that one read shows the choice admitted', async () => {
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

  it('SPW-13 a session refusal of the command keeps the record and reads nothing', async () => {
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

  it('SPW-58 a session that ends midway leaves the record for a later check, and reads nothing', async () => {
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
  it('SPW-58 clears a record the story read shows resolved', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => admitted);
    const { result } = await commandOnScreen();
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(result.current.command.status).toBe('idle');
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
        .invalidateQueries({
          queryKey: storyViewOptions(OWNER, STORY).queryKey,
        })
        .catch(() => undefined);
    });
    await waitFor(() => {
      expect(reads).toBe(2);
    });
    check(result);
    expect(result.current.command.status).not.toBe('idle');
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
  ])(
    'SPW-12 SPW-58 checking with %s keeps the record',
    async (_name, answer) => {
      window.sessionStorage.setItem(RECORD, record);
      let next: () => Response = () => HttpResponse.json(first);
      serveStory(() => next());
      const { result } = await commandOnScreen();
      next = answer;
      check(result);
      await waitFor(() => {
        expect(result.current.command.notice).toBe('stillUnknown');
      });
      expect(stored()).toBe(record);
    },
  );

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
      expect(result.current.command.notice).toBe('stillUnknown');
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

  it('SPW-58 a retry is resolved once its failed attempt is no longer the one shown', async () => {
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
      expect(result.current.command.notice).toBe('stillUnknown');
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

function sendAgain(result: Screen) {
  act(() => {
    result.current.command.sendAgain();
  });
}

describe('useCommand: sending again', () => {
  it('SPW-59 SPW-8 sends the record once for a double press, and stays blocked while it is out', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => first);
    const answer = held(accepted);
    const sent = servePost(CHOICE, answer.respond);
    const { result, client } = await commandOnScreen();
    act(() => {
      result.current.command.sendAgain();
      result.current.command.sendAgain();
    });
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    check(result);
    expect(client.getMutationCache().getAll()).toHaveLength(1);
    expect(result.current.command.status).toBe('resending');
    answer.release();
    await waitFor(() => {
      expect(result.current.command.status).toBe('idle');
    });
    expect(sent).toEqual([
      {
        url: `${API}/${CHOICE}`,
        body: { option: 1, maximum: '12000' },
        stored: record,
      },
    ]);
    expect(stored()).toBeNull();
  });

  it('SPW-59 sends a retry again with the same attempt and maximum', async () => {
    const retry = { kind: 'retry', attemptId: uuid(8), maximum: '15000' };
    window.sessionStorage.setItem(
      RECORD,
      JSON.stringify({ storyId: STORY, command: retry }),
    );
    serveStory(() =>
      view(null, {
        continuation: {
          state: 'failed',
          reason: 'deadline',
          retry: { attemptId: uuid(8), maximum: '20000' },
        },
      }),
    );
    const sent = servePost(`attempts/${uuid(8)}/retry`, accepted);
    const { result } = await commandOnScreen();
    sendAgain(result);
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(sent.map((call) => call.body)).toEqual([{ maximum: '15000' }]);
  });

  it('SPW-59 SPW-13 a refusal that proves nothing was started clears the record and says why', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => first);
    servePost(CHOICE, () => problem(503, 'writing_paused'));
    const { result } = await commandOnScreen();
    sendAgain(result);
    await waitFor(() => {
      expect(result.current.command.notice).toBe('writingPaused');
    });
    expect(stored()).toBeNull();
  });

  it.each([
    ['not_found', () => problem(404, 'not_found')],
    ['a server failure', () => problem(500, 'internal_error')],
    ['a lost answer', () => HttpResponse.error()],
  ])('SPW-59 %s keeps the record', async (_name, answer) => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => first);
    servePost(CHOICE, answer);
    const { result } = await commandOnScreen();
    sendAgain(result);
    await waitFor(() => {
      expect(result.current.command.notice).toBe('stillUnknown');
    });
    expect(stored()).toBe(record);
    expect(result.current.command.status).toBe('unconfirmed');
  });

  it('SPW-59 SPW-24 sends nothing for a story this session has been refused, and keeps the record', async () => {
    window.sessionStorage.setItem(RECORD, record);
    serveStory(() => problem(404, 'not_found'));
    const sent = servePost(CHOICE, accepted);
    const { result, client } = await commandOnScreen();
    sendAgain(result);
    await ended(client, 'success');
    expect(sent).toHaveLength(0);
    expect(stored()).toBe(record);
  });
});
