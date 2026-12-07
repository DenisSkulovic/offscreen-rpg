import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OwnerScope, PageIdentity } from '../src/owner-scope';

const reload = vi.fn();
beforeEach(() => {
  reload.mockReset();
  vi.stubGlobal('location', { reload });
});
afterEach(() => vi.unstubAllGlobals());

const NOTICE = 'Your session needs refreshing. Reload to continue securely.';

const ownerChanged = { status: 409, code: 'web_owner_changed' };

let client: QueryClient;
function Probe() {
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
  const query = useQuery({ queryKey: [id], queryFn: run });
  return <p>{`${id}:${query.status}`}</p>;
}

function Mutation({ run }: { run: () => Promise<string> }) {
  const mutation = useMutation({ mutationFn: run });
  return <button onClick={() => mutation.mutate()}>Send</button>;
}

describe('OwnerScope', () => {
  it('keeps one cache for pages of the same session', () => {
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

  it('drops the old private interface and reloads once for another session', async () => {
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
    await waitFor(() => expect(reload).toHaveBeenCalledTimes(1));
    expect(effect).not.toHaveBeenCalled();
    expect(screen.queryByText('private of a')).not.toBeInTheDocument();
    expect(first.getQueryData(['private'])).toBeUndefined();
  });

  it('handles concurrent owner refusals from queries once', async () => {
    const run = vi.fn(() => Promise.reject(ownerChanged));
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

  it('handles an owner refusal from a mutation and never replays it', async () => {
    const run = vi.fn(() => Promise.reject(ownerChanged));
    render(scope('a', <Mutation run={run} />));
    client.setQueryData(['private'], 'secret');
    await userEvent.setup().click(screen.getByRole('button'));
    expect(await screen.findByRole('alert')).toHaveTextContent(NOTICE);
    expect(run).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(['private'])).toBeUndefined();
  });

  it('tells a mutation already running that its scope is over', async () => {
    let finish!: () => void;
    const after = vi.fn();
    function Chain() {
      const mutation = useMutation({
        mutationFn: async (_: void, { meta }) => {
          await new Promise<void>((resolve) => (finish = resolve));
          after((meta?.scope as AbortSignal).aborted);
        },
      });
      return <button onClick={() => mutation.mutate()}>Chain</button>;
    }
    render(
      scope(
        'a',
        <>
          <Chain />
          <Query id="one" run={() => Promise.reject({ status: 401 })} />
        </>,
      ),
    );
    // The query refuses on mount; click before it settles.
    screen.getByRole('button', { name: 'Chain' }).click();
    await screen.findByRole('alert');
    await act(async () => finish());
    expect(after).toHaveBeenCalledWith(true);
  });

  it('cancels in-flight reads, whose late result cannot return to the cache', async () => {
    const reads: { signal: AbortSignal; settle: (value: string) => void }[] =
      [];
    function Slow() {
      useQuery({
        queryKey: ['slow'],
        queryFn: ({ signal }) =>
          new Promise<string>((settle) => reads.push({ signal, settle })),
      });
      return null;
    }
    render(
      scope(
        'a',
        <>
          <Slow />
          <Mutation run={() => Promise.reject({ status: 401 })} />
        </>,
      ),
    );
    await userEvent.setup().click(screen.getByRole('button'));
    await screen.findByRole('alert');
    expect(reads[0]?.signal.aborted).toBe(true);
    await act(async () => reads[0]?.settle('late'));
    expect(client.getQueryData(['slow'])).toBeUndefined();
  });

  it.each([
    { status: 409, code: 'selection_stale' },
    { status: 404, code: 'web_owner_changed' },
    new Error('network'),
  ])('leaves other failures to the feature (%o)', async (error) => {
    const view = render(scope('a', null));
    client.setQueryData(['private'], 'kept');
    view.rerender(
      scope('a', <Query id="one" run={() => Promise.reject(error)} />),
    );
    expect(await screen.findByText('one:error')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(client.getQueryData(['private'])).toBe('kept');
  });
});
