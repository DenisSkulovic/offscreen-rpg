import {
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerScope, PageIdentity } from '../src/owner-scope';

// The entry also exports the sign-in screens; their client is not under test here.
vi.mock('../src/auth-client', () => ({ authClient: {} }));

const reload = vi.fn();
beforeEach(() => {
  reload.mockReset();
  vi.stubGlobal('location', { reload });
});
afterEach(() => vi.unstubAllGlobals());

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
  const query = useQuery(queryOptions({ queryKey: [id], queryFn: run }));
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

  it('AW-16 drops the private interface and reloads once for another session', async () => {
    const effect = vi.fn();
    function Private() {
      effect();
      return <p>private of b</p>;
    }
    const view = render(scope('a', <p>private of a</p>));
    const first = client;
    first.setQueryData(['private'], 'secret');
    view.rerender(
      // The layout keeps its first tag even if it is handed a new one.
      scope(
        'b',
        <>
          <p>private of a</p>
          <PageIdentity ownerTag="b">
            <Private />
          </PageIdentity>
        </>,
      ),
    );
    await waitFor(() => {
      expect(reload).toHaveBeenCalledTimes(1);
    });
    expect(effect).not.toHaveBeenCalled();
    expect(screen.queryByText('private of a')).not.toBeInTheDocument();
    expect(first.getQueryData(['private'])).toBeUndefined();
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

  it('AW-17 handles an owner refusal from a command and never sends it again', async () => {
    const run = vi.fn(() => Promise.reject(asError(ownerChanged)));
    render(scope('a', <Mutation run={run} />));
    client.setQueryData(['private'], 'secret');
    await userEvent.setup().click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent(NOTICE);
    expect(run).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(['private'])).toBeUndefined();
  });

  it('AW-19 aborts the signal of a command already running', async () => {
    let finish!: () => void;
    const after = vi.fn();
    function Chain() {
      const mutation = useMutation({
        mutationFn: async (_input: unknown, { meta }) => {
          await new Promise<void>((resolve) => (finish = resolve));
          const scope = meta?.scope;
          after(scope instanceof AbortSignal && scope.aborted);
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

  it('AW-17 cancels in-flight reads, whose late result cannot return to the cache', async () => {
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
    await userEvent.setup().click(screen.getByRole('button'));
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

  it('AW-20 retries no failed read unless the feature asks', async () => {
    const run = vi.fn(() => Promise.reject(new Error('network')));
    render(scope('a', <Query id="once" run={run} />));
    expect(await screen.findByText('once:error')).toBeInTheDocument();
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('AW-18 moves focus to the notice', async () => {
    const run = vi.fn(() => Promise.reject(asError(ownerChanged)));
    render(scope('a', <Query id="one" run={run} />));
    const notice = await screen.findByRole('alert');
    expect(notice.contains(document.activeElement)).toBe(true);
  });

  it('AW-22 leaves the owner-refusal rule to web-http and exports no copy', async () => {
    const entry = (await import('../src/index')) as Record<string, unknown>;
    expect(entry).not.toHaveProperty('isOwnerRefusal');
  });

  it('AW-26 a scope ending during a command says its outcome is unknown', async () => {
    let finish: (value: string) => void = () => {
      void 0;
    };
    const run = vi.fn(
      () => new Promise<string>((resolve) => (finish = resolve)),
    );
    const view = render(scope('a', <Mutation run={run} />));
    await userEvent.setup().click(screen.getByRole('button'));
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
});
