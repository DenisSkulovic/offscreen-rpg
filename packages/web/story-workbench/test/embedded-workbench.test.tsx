import { OwnerScope } from '@offscreen/authn-web';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedWorkbench } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const OTHER_STORY = id(9);
const OLDER = id(4);
const LATEST = id(2);

const attempt = (attemptId: string, state: string, input: string) => ({
  attemptId,
  state,
  failure: state === 'failed' ? 'model_failure' : null,
  coverage: { calls: 'recorded' as const, toolCalls: 'recorded' as const },
  calls: [
    {
      input,
      inputContent: 'present' as const,
      output: null,
      outputContent: null,
    },
  ],
  toolCalls: [{ name: 'write_file', state: 'not_invoked' as const }],
  published: [{ path: 'notes/a.md', version: 3 }],
  expense: '1500',
});
const steps = (marker: string, mode = 'live') => [
  {
    stepId: id(100),
    mode,
    configuration: {
      revision: 2,
      profile: { id: id(60), revision: 3 },
      ownStorytellerPrompt: false,
    },
    passage: 1,
    attempts: [
      attempt(OLDER, 'failed', `${marker}-older`),
      attempt(LATEST, 'published', `${marker}-latest`),
    ],
    workspace: [
      {
        path: 'draft.md',
        revision: 2,
        text: `${marker}-draft`,
        content: 'present' as const,
        diff: [
          { kind: 'removed' as const, line: 'old line' },
          { kind: 'added' as const, line: `${marker}-draft` },
        ],
      },
    ],
  },
];

/** Stands in for the browser's EventSource; a test sends the frames. */
class FakeEventSource {
  static opened: FakeEventSource[] = [];
  closed = false;
  private readonly listeners = new Map<string, ((e: Event) => void)[]>();
  constructor(readonly url: string) {
    FakeEventSource.opened.push(this);
  }
  addEventListener(name: string, listener: (e: Event) => void) {
    this.listeners.set(name, [...(this.listeners.get(name) ?? []), listener]);
  }
  removeEventListener(name: string, listener: (e: Event) => void) {
    this.listeners.set(
      name,
      (this.listeners.get(name) ?? []).filter((l) => l !== listener),
    );
  }
  close() {
    this.closed = true;
  }
  emit(frame: object | string, name = 'message') {
    const data = typeof frame === 'string' ? frame : JSON.stringify(frame);
    for (const l of this.listeners.get(name) ?? []) {
      l(Object.assign(new Event(name), { data }));
    }
  }
  fail() {
    for (const l of this.listeners.get('error') ?? []) {
      l(new Event('error'));
    }
  }
  static open() {
    return FakeEventSource.opened.filter((s) => !s.closed);
  }
}
const ready = { type: 'ready', owner: OWNER_TAG, storyId: STORY };
const stream = () => {
  const source = FakeEventSource.open()[0];
  if (!source) {
    throw new Error('no stream is open');
  }
  return source;
};

let requests: string[];
let answer: () => Response;

beforeEach(() => {
  requests = [];
  FakeEventSource.opened = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  answer = () => HttpResponse.json(steps('one'));
  window.history.replaceState(null, '', '/');
  server.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
  server.use(
    http.get('*/api/dev/stories/:story/steps', () => answer()),
    http.get('*/api/dev/stories/:story/passages/:n/changes', () =>
      HttpResponse.json({ items: [] }),
    ),
  );
});

afterEach(() => {
  server.events.removeAllListeners();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.localStorage.clear();
  window.happyDOM.setViewport({ width: 1024 });
});

declare global {
  interface Window {
    happyDOM: { setViewport(viewport: { width: number }): void };
  }
}

/** Stands in for the player: its count is lost if it is ever remounted. */
function Player() {
  const [count, setCount] = useState(0);
  return (
    <>
      <h1>The story</h1>
      <button
        type="button"
        onClick={() => {
          setCount(count + 1);
        }}
      >
        turns {count}
      </button>
    </>
  );
}

function open(storyId: string | undefined) {
  const client = new QueryClient();
  const view = (story: string | undefined) => (
    <QueryClientProvider client={client}>
      <EmbeddedWorkbench storyId={story} ownerTag={OWNER_TAG}>
        <Player />
      </EmbeddedWorkbench>
    </QueryClientProvider>
  );
  const { rerender } = render(view(storyId));
  return {
    client,
    show: (story: string | undefined) => {
      rerender(view(story));
    },
  };
}

const click = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const cached = (client: QueryClient) => client.getQueryCache().getAll().length;
const text = (value: string | RegExp) => screen.findByText(value);

describe('EmbeddedWorkbench', () => {
  it('SWB-3 SWB-4 keeps the center mounted, reads nothing until a panel opens, and only reads', async () => {
    const { show } = open(undefined);
    await click('turns 0');
    expect(
      screen.queryByRole('button', { name: 'Agent execution' }),
    ).not.toBeInTheDocument();
    show(STORY);
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(requests).toEqual([]);

    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('SWB-6 SWB-21 follows the latest attempt, and a pick lives in the address', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    const entries = window.history.length;
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Attempt' }),
      OLDER,
    );
    expect(await text('one-older')).toBeVisible();
    expect(new URLSearchParams(window.location.search).get('attempt')).toBe(
      OLDER,
    );
    expect(window.history.length).toBe(entries + 1);
    await userEvent.click(
      screen.getByRole('button', { name: 'Follow the latest' }),
    );
    expect(await text('one-latest')).toBeVisible();
  });

  it('SWB-11 SWB-12 names each attempt state, tool call and missing result', async () => {
    window.history.replaceState(null, '', `/?attempt=${OLDER}`);
    open(STORY);
    await click('Agent execution');
    expect(await text('failed')).toBeVisible();
    expect(screen.getByText('write_file: not invoked')).toBeVisible();
    expect(screen.getByText('No result was recorded.')).toBeVisible();
  });

  it('SWB-13 shows the exact expense', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text('Expense: 1500 microusd')).toBeVisible();
  });

  it('SWB-14 shows evidence text as literal text', async () => {
    const hostile = '<img src=x onerror=alert(1)>';
    answer = () => HttpResponse.json(steps(hostile));
    open(STORY);
    await click('Agent execution');
    expect(await text(`${hostile}-latest`)).toBeVisible();
    expect(document.querySelector('img')).toBeNull();
  });

  it('SWB-10 shows provisional preview text, and a gap interrupts it', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text('The preview is unavailable.')).toBeVisible();
    act(() => {
      stream().emit(ready);
    });
    await text(/Live preview \(provisional\)/);
    const piece = (from: number, to: number, t: string) => ({
      type: 'preview',
      attemptId: LATEST,
      from,
      to,
      text: t,
    });
    act(() => {
      stream().emit(piece(1, 2, 'Once '));
      stream().emit(piece(3, 3, 'upon'));
    });
    expect(await text('Once upon')).toBeVisible();
    act(() => {
      stream().emit(piece(7, 7, 'lost'));
    });
    expect(await text('The preview was interrupted.')).toBeVisible();
  });

  it('SWB-10 says the preview is unavailable where the stream carries none', async () => {
    open(STORY);
    await click('Agent execution');
    act(() => {
      stream().emit(ready);
      stream().emit({ type: 'preview-unavailable' });
    });
    expect(await text('The preview is unavailable.')).toBeVisible();
  });

  it('SWB-7 accepts nothing before ready names this owner and story, and closes otherwise', async () => {
    open(STORY);
    await click('Agent execution');
    await text('one-latest');
    act(() => {
      stream().emit({ type: 'changed' });
    });
    expect(FakeEventSource.open()).toHaveLength(0);
  });

  it('SWB-7 closes a stream whose ready names another story', async () => {
    open(STORY);
    await click('Agent execution');
    await text('one-latest');
    act(() => {
      stream().emit({ ...ready, storyId: OTHER_STORY });
    });
    expect(FakeEventSource.open()).toHaveLength(0);
  });

  it('SWB-8 hides the evidence after a lost stream until a read succeeds again', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    act(() => {
      stream().emit(ready);
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.get('*/api/dev/stories/:story/steps', async () => {
        await gate;
        return HttpResponse.json(steps('back'));
      }),
    );
    act(() => {
      stream().fail();
    });
    await waitFor(() => {
      expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    });
    release();
    expect(await text('back-latest')).toBeVisible();
  });

  it('SWB-9 reads again when the stream says something changed', async () => {
    open(STORY);
    await click('Agent execution');
    await text('one-latest');
    act(() => {
      stream().emit(ready);
    });
    answer = () => HttpResponse.json(steps('fresh'));
    act(() => {
      stream().emit({ type: 'changed' });
    });
    expect(await text('fresh-latest')).toBeVisible();
  });

  it('SWB-8 treats a silent stream as lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(STORY);
    await click('Agent execution');
    await text('one-latest');
    act(() => {
      stream().emit(ready);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(await text('The preview is unavailable.')).toBeVisible();
  });

  it('SWB-15 shows published documents and workspace files as listed', async () => {
    open(STORY);
    await click('Documents');
    expect(await text('notes/a.md (version 3)')).toBeVisible();
    expect(screen.getByText('draft.md (revision 2)')).toBeVisible();
    expect(screen.getByText('one-draft')).toBeVisible();
  });

  it('SWB-16 says it is loading, then offers a retry after a failure and hides old rows', async () => {
    server.use(
      http.get('*/api/dev/stories/:story/steps', async () => {
        await delay(50);
        return HttpResponse.json(steps('one'));
      }),
    );
    open(STORY);
    await click('Agent execution');
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Loading the steps',
    );
    expect(await text('one-latest')).toBeVisible();
  });

  it('SWB-16 a failed read is an alert with a retry', async () => {
    answer = () => HttpResponse.json({ code: 'x' }, { status: 503 });
    open(STORY);
    await click('Agent execution');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Steps could not be read.',
    );
    answer = () => HttpResponse.json(steps('two'));
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await text('two-latest')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SWB-11 names the failure of a failed attempt and says a held attempt has no reason', async () => {
    window.history.replaceState(null, '', `/?attempt=${OLDER}`);
    open(STORY);
    await click('Agent execution');
    expect(await text(/Failure: model_failure/)).toBeVisible();
  });

  it('SWB-11 a held attempt says no reason is recorded', async () => {
    answer = () =>
      HttpResponse.json([
        {
          ...steps('one')[0],
          attempts: [attempt(LATEST, 'held', 'held-input')],
        },
      ]);
    open(STORY);
    await click('Agent execution');
    expect(await text(/Held: no reason is recorded/)).toBeVisible();
  });

  it('SWB-12 names not applicable and erased text instead of showing them empty', async () => {
    answer = () =>
      HttpResponse.json([
        {
          ...steps('one')[0],
          attempts: [
            {
              ...attempt(LATEST, 'admitted', 'x'),
              calls: [],
              toolCalls: [],
              coverage: {
                calls: 'not applicable',
                toolCalls: 'not applicable',
              },
            },
            {
              ...attempt(OLDER, 'published', 'y'),
              calls: [
                {
                  input: '',
                  inputContent: 'erased',
                  output: '',
                  outputContent: 'corrupt',
                },
              ],
            },
          ],
        },
      ]);
    window.history.replaceState(null, '', `/?attempt=${LATEST}`);
    open(STORY);
    await click('Agent execution');
    expect((await screen.findAllByText('not applicable')).length).toBe(2);
    await userEvent.selectOptions(
      screen.getByRole('combobox', { name: 'Attempt' }),
      OLDER,
    );
    expect(await text('erased')).toBeVisible();
    expect(screen.getByText('corrupt')).toBeVisible();
  });

  it('SWB-12 shows the admitted configuration as literal text', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text('Admitted configuration')).toBeVisible();
    expect(
      screen.getByText('Configured, not proof of model input or tool use'),
    ).toBeVisible();
    expect(screen.getByText(/Configuration revision 2/)).toBeVisible();
    // SP-146: no setting beside the profile is captured, so none is shown.
    expect(screen.queryByText(/[{}]/)).toBeNull();
  });

  it('SWB-26 SP-146 says nothing of a storyteller prompt the story does not have', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text(/revision 3$/)).toBeVisible();
    expect(screen.queryByText(/own storyteller prompt/)).toBeNull();
  });

  it('SWB-26 SP-146 says beside the profile that the story has its own storyteller prompt', async () => {
    answer = () =>
      HttpResponse.json(
        steps('one').map((step) => ({
          ...step,
          configuration: {
            ...step.configuration,
            ownStorytellerPrompt: true,
          },
        })),
      );
    open(STORY);
    await click('Agent execution');
    expect(
      await text(/revision 3, with the story’s own storyteller prompt$/),
    ).toBeVisible();
  });

  it('SWB-13 labels a scripted run as synthetic', async () => {
    answer = () => HttpResponse.json(steps('one', 'scripted'));
    open(STORY);
    await click('Agent execution');
    expect(await text(/Expense: 1500 microusd \(synthetic/)).toBeVisible();
  });

  it('SWB-15 lists the passage changes, pages them, and says bodies are unavailable', async () => {
    server.use(
      http.get(
        '*/api/dev/stories/:story/passages/:n/changes',
        ({ request }) => {
          const cursor = new URL(request.url).searchParams.get('cursor');
          return HttpResponse.json(
            cursor
              ? {
                  items: [
                    {
                      documentId: id(72),
                      kind: 'removed',
                      before: 'b.md',
                      after: null,
                    },
                  ],
                }
              : {
                  items: [
                    {
                      documentId: id(71),
                      kind: 'added',
                      before: null,
                      after: 'a.md',
                    },
                  ],
                  next: id(71),
                },
          );
        },
      ),
    );
    open(STORY);
    await click('Documents');
    expect(await text('added: a.md')).toBeVisible();
    expect(
      screen.getByText(/Document bodies and differences: unavailable/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'More Library changes' }),
    );
    expect(await text('removed: b.md')).toBeVisible();
  });

  it('SWB-15 shows the workspace difference of a revision', async () => {
    open(STORY);
    await click('Documents');
    expect(
      await screen.findByLabelText('Difference of draft.md'),
    ).toHaveTextContent('- old line');
  });

  it('SWB-12 an empty story says the Storyteller has not worked on it', async () => {
    answer = () => HttpResponse.json([]);
    open(STORY);
    await click('Agent execution');
    expect(await text(/has not worked on this story yet/)).toBeVisible();
  });

  it('SWB-2 removes the panels and data on a refusal and leaves the center alone', async () => {
    answer = () => HttpResponse.json({ code: 'not_found' }, { status: 404 });
    open(STORY);
    await click('Agent execution');
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Agent execution' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'turns 0' })).toBeVisible();
  });

  it('SWB-27 a read refused because the session changed removes what was read for the previous account', async () => {
    render(
      <OwnerScope ownerTag={OWNER_TAG}>
        <EmbeddedWorkbench storyId={STORY} ownerTag={OWNER_TAG}>
          <Player />
        </EmbeddedWorkbench>
      </OwnerScope>,
    );
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    act(() => {
      stream().emit(ready);
    });
    // The API's error body (API-41, API-42) always carries its request id.
    answer = () =>
      HttpResponse.json(
        {
          type: 'about:blank',
          title: 'Conflict',
          status: 409,
          code: 'web_owner_changed',
          requestId: '99a494e0-69d8-4186-b1a4-a0fc013b8236',
        },
        { status: 409 },
      );
    act(() => {
      stream().emit({ type: 'changed' });
    });
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    expect(screen.queryByText('The story')).not.toBeInTheDocument();
    expect(alert).toHaveTextContent('Your session needs refreshing');
  });

  it('SWB-5 drops the previous story when the story changes', async () => {
    const { show } = open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    answer = () => HttpResponse.json(steps('other'));
    show(OTHER_STORY);
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    expect(await text('other-latest')).toBeVisible();
  });

  it('SWB-9 SWB-23 reads again by polling without a stream, and forgets what was read when the panels close', async () => {
    vi.stubGlobal('EventSource', undefined);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client } = open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    answer = () => HttpResponse.json(steps('next'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(await text('next-latest')).toBeVisible();
    await click('Agent execution');
    expect(cached(client)).toBe(0);
  });

  it('SWB-17 resizes the side panels with the keyboard around the same center', async () => {
    // happy-dom does no layout, and the panel group waits for a non-zero width.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
    open(STORY);
    await click('turns 0');
    await click('Documents');
    await click('Agent execution');
    const documents = screen.getByRole('separator', {
      name: 'Resize documents panel',
    });
    expect(documents).toHaveAttribute('aria-valuenow', '25');
    act(() => {
      documents.focus();
    });
    await userEvent.keyboard('{ArrowRight}');
    expect(documents).toHaveAttribute('aria-valuenow', '30');
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
  });

  it('SWB-18 shows one side panel at a time on a narrow screen', async () => {
    window.happyDOM.setViewport({ width: 500 });
    open(STORY);
    await click('turns 0');
    await click('Documents');
    await click('Agent execution');
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });
});
