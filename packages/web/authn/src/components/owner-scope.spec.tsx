import {
  onlineManager,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { ApiError } from '@offscreen/web-http';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerScope } from './owner-scope';
import { PageIdentity } from './page-identity';

const reload = vi.fn();
// A test document cannot be reloaded; the setup removes the stub.
beforeEach(() => {
  reload.mockReset();
  vi.stubGlobal('location', { reload });
});
afterEach(() => {
  onlineManager.setOnline(true);
});

const NOTICE = 'Your session needs refreshing. Reload to continue securely.';

const ownerChanged = { status: 409, code: 'web_owner_changed' };

function asError(value: object): Error {
  return Object.assign(new Error('test failure'), value);
}

let client!: QueryClient;
function Probe() {
  // Test helper: capture the scope's QueryClient synchronously on first render.
  // eslint-disable-next-line react-hooks/globals -- intentional test capture
  client = useQueryClient();
  return null;
}

function scope(tag: string, children: React.ReactNode) {
  return (
    <OwnerScope ownerTag={tag}>
      <Probe />
      {children}
    </OwnerScope>
  );
}

function Query({ id, run }: { id: string; run: () => Promise<string> }) {
  const query = useQuery(
    // Only shortens the wait before a retry.
    queryOptions({ queryKey: [id], queryFn: run, retryDelay: 1 }),
  );
  return <p>{`${id}:${query.status}`}</p>;
}

function Mutation({ run }: { run: () => Promise<string> }) {
  const mutation = useMutation({ mutationFn: run });
  return (
    <button
      type="button"
      onClick={() => {
        mutation.mutate();
      }}
    >
      Send
    </button>
  );
}

describe('OwnerScope', () => {
  it('AW-15 keeps one cache for pages of the same session', () => {
    const page = (id: string) =>
      scope(
        'a',
        <PageIdentity key={id} ownerTag="a">
          <p>{id}</p>
        </PageIdentity>,
      );
    const view = render(page('one'));
    const first = client;
    first.setQueryData(['private'], 'secret');
    view.rerender(page('two'));
    expect(client).toBe(first);
    expect(client.getQueryData(['private'])).toBe('secret');
    expect(screen.getByText('two')).toBeInTheDocument();
  });

  it('AW-17 handles concurrent owner refusals once, without reloading', async () => {
    const run = vi.fn(() => Promise.reject(asError(ownerChanged)));
    const view = render(scope('a', null));
    client.setQueryData(['private'], 'secret');
    view.rerender(
      scope(
        'a',
        <>
          <Query id="one" run={run} />
          <Query id="two" run={run} />
        </>,
      ),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(NOTICE);
    // The observers are unmounted, and nothing reloads on its own.
    const calls = run.mock.calls.length;
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(run.mock.calls.length).toBe(calls);
    expect(reload).not.toHaveBeenCalled();
    await userEvent
      .setup()
      .click(screen.getByRole('button', { name: 'Reload' }));
    expect(reload).toHaveBeenCalledTimes(1);
  });

  it('AW-17 AW-34 handles an owner refusal from a command and never sends it again', async () => {
    const run = vi.fn(() => Promise.reject(asError(ownerChanged)));
    render(scope('a', <Mutation run={run} />));
    client.setQueryData(['private'], 'secret');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Send' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(NOTICE);
    expect(run).toHaveBeenCalledTimes(1);
    expect(
      screen.queryByRole('button', { name: 'Send' }),
    ).not.toBeInTheDocument();
    expect(client.getQueryData(['private'])).toBeUndefined();
  });

  it('AW-19 aborts the signal of a command already running', async () => {
    let finish!: () => void;
    const after = vi.fn();
    function Chain() {
      const mutation = useMutation({
        mutationFn: async (_input: unknown, { meta }) => {
          await new Promise<void>((resolve) => (finish = resolve));
          after(meta?.scope.aborted);
        },
      });
      return (
        <button
          type="button"
          onClick={() => {
            mutation.mutate();
          }}
        >
          Chain
        </button>
      );
    }
    render(
      scope(
        'a',
        <>
          <Chain />
          <Query
            id="one"
            run={() => Promise.reject(asError({ status: 401 }))}
          />
        </>,
      ),
    );
    // The query refuses on mount; click before it settles.
    screen.getByRole('button', { name: 'Chain' }).click();
    await screen.findByRole('alert');
    await act(async () => {
      await Promise.resolve();
      finish();
    });
    expect(after).toHaveBeenCalledWith(true);
  });

  it('AW-34 cancels in-flight reads, whose late result cannot return to the cache', async () => {
    const reads: { signal: AbortSignal; settle: (value: string) => void }[] =
      [];
    function Slow() {
      useQuery(
        queryOptions({
          queryKey: ['slow'],
          queryFn: ({ signal }) =>
            new Promise<string>((settle) => reads.push({ signal, settle })),
        }),
      );
      return null;
    }
    render(
      scope(
        'a',
        <>
          <Slow />
          <Mutation run={() => Promise.reject(asError({ status: 401 }))} />
        </>,
      ),
    );
    await userEvent.setup().click(screen.getByRole('button', { name: 'Send' }));
    await screen.findByRole('alert');
    expect(reads[0]?.signal.aborted).toBe(true);
    await act(async () => {
      await Promise.resolve();
      reads[0]?.settle('late');
    });
    expect(client.getQueryData(['slow'])).toBeUndefined();
  });

  it.each([
    { status: 409, code: 'selection_stale' },
    { status: 404, code: 'web_owner_changed' },
    new Error('network'),
  ])('AW-21 leaves other failures to the feature (%o)', async (error) => {
    const view = render(scope('a', null));
    client.setQueryData(['private'], 'kept');
    view.rerender(
      scope(
        'a',
        <Query
          id="one"
          run={() =>
            Promise.reject(error instanceof Error ? error : asError(error))
          }
        />,
      ),
    );
    expect(await screen.findByText('one:error')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(client.getQueryData(['private'])).toBe('kept');
  });

  it.each([
    ['a transient failure', new ApiError(503, 'unavailable'), 2],
    ['a refusal', new ApiError(404, 'not_found'), 1],
    ['a failure that is not an answer', new Error('bug'), 1],
  ])(
    'AW-20 a read that ends in %s (%s) is sent %i time(s)',
    async (_name, error, sent) => {
      const run = vi.fn(() => Promise.reject(error));
      render(scope('a', <Query id="read" run={run} />));
      expect(await screen.findByText('read:error')).toBeInTheDocument();
      expect(run).toHaveBeenCalledTimes(sent);
    },
  );

  it.each([
    [29_000, 0],
    [31_000, 1],
  ])('AW-20 what was read %i ms ago is read again %i time(s)', (age, again) => {
    const run = vi.fn(() => Promise.resolve('new'));
    const view = render(scope('a', null));
    client.setQueryData(['read'], 'old', { updatedAt: Date.now() - age });
    view.rerender(scope('a', <Query id="read" run={run} />));
    expect(run).toHaveBeenCalledTimes(again);
  });

  it('AW-35 a command issued offline fails at once and is not sent on reconnect', async () => {
    const run = vi.fn(() => Promise.reject(new ApiError(0, 'transport')));
    render(scope('a', <Mutation run={run} />));
    act(() => {
      onlineManager.setOnline(false);
    });
    screen.getByRole('button', { name: 'Send' }).click();
    await waitFor(() => {
      expect(client.getMutationCache().getAll()[0]?.state).toMatchObject({
        status: 'error',
        isPaused: false,
      });
    });
    await act(async () => {
      onlineManager.setOnline(true);
      await client.resumePausedMutations();
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('AW-35 a command is not retried, not even after a transient failure', async () => {
    const run = vi.fn(() => Promise.reject(new ApiError(503, 'unavailable')));
    render(scope('a', <Mutation run={run} />));
    screen.getByRole('button', { name: 'Send' }).click();
    await waitFor(() => {
      expect(client.isMutating()).toBe(0);
      expect(client.getMutationCache().getAll()[0]?.state.status).toBe('error');
    });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('AW-18 moves focus to the notice', async () => {
    const run = vi.fn(() => Promise.reject(asError(ownerChanged)));
    render(scope('a', <Query id="one" run={run} />));
    const notice = await screen.findByRole('alert');
    expect(notice.contains(document.activeElement)).toBe(true);
  });

  it('AW-18 the notice of a refusal is a page with one main and one h1', async () => {
    const run = vi.fn(() => Promise.reject(asError(ownerChanged)));
    render(scope('a', <Query id="one" run={run} />));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
  });

  it('AW-18 the notice of a changed session is a page with one main and one h1, and takes focus', () => {
    render(scope('a', <PageIdentity ownerTag="b">private of b</PageIdentity>));
    expect(screen.getAllByRole('main')).toHaveLength(1);
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getByRole('status')).toHaveFocus();
  });

  it('AW-26 a scope ending during a command says its outcome is unknown', async () => {
    let finish: (value: string) => void = () => {
      void 0;
    };
    const run = vi.fn(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    const view = render(scope('a', <Mutation run={run} />));
    await userEvent.setup().click(screen.getByRole('button', { name: 'Send' }));
    view.rerender(
      scope(
        'a',
        <Query id="gone" run={() => Promise.reject(asError(ownerChanged))} />,
      ),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /may or may not have/i,
    );
    finish('late');
  });

  it.fails(
    'AW-26 a scope ending after a command without a known outcome says that it is unknown',
    async () => {
      const run = () => Promise.reject(new ApiError(0, 'transport'));
      const view = render(scope('a', <Mutation run={run} />));
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Send' }));
      await waitFor(() => {
        expect(client.getMutationCache().getAll()[0]?.state.status).toBe(
          'error',
        );
      });
      view.rerender(
        scope(
          'a',
          <Query id="gone" run={() => Promise.reject(asError(ownerChanged))} />,
        ),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /may or may not have/i,
      );
    },
  );

  // How a feature tells the scope is open; Story Play and Stories resolve with such a word today.
  it.fails(
    'AW-26 a scope ending after a feature recorded an unknown outcome says that it is unknown',
    async () => {
      const view = render(
        scope('a', <Mutation run={() => Promise.resolve('stillUnknown')} />),
      );
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Send' }));
      await waitFor(() => {
        expect(client.getMutationCache().getAll()[0]?.state.status).toBe(
          'success',
        );
      });
      view.rerender(
        scope(
          'a',
          <Query id="gone" run={() => Promise.reject(asError(ownerChanged))} />,
        ),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /may or may not have/i,
      );
    },
  );

  it.fails(
    'AW-26 a command that was refused is not said to have perhaps taken effect',
    async () => {
      const run = () => Promise.reject(asError(ownerChanged));
      render(scope('a', <Mutation run={run} />));
      await userEvent
        .setup()
        .click(screen.getByRole('button', { name: 'Send' }));
      expect(await screen.findByRole('alert')).not.toHaveTextContent(
        /may or may not have/i,
      );
    },
  );

  it.todo(
    'AW-31 a page still open shows nothing private once its session ended in another tab (browser suite)',
  );
});
