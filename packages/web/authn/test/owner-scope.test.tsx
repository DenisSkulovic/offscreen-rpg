import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { QueryClient } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { OwnerScope } from '../src/owner-scope';

const refresh = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh }) }));

const ownerChanged = { status: 409, code: 'web_owner_changed' };

let client: QueryClient;
function Probe() {
  client = useQueryClient();
  return null;
}

function scope(tag: string, children: React.ReactNode) {
  return (
    <OwnerScope key={tag} ownerTag={tag}>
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
  it('remounts with an empty cache when the tag changes', () => {
    const view = render(scope('a', null));
    const first = client;
    first.setQueryData(['private'], 'secret');

    view.rerender(scope('a', null));
    expect(client).toBe(first);

    view.rerender(scope('b', null));
    expect(client).not.toBe(first);
    expect(client.getQueryData(['private'])).toBeUndefined();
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
    await waitFor(() => expect(refresh).toHaveBeenCalled());
    await act(async () => {});
    expect(refresh).toHaveBeenCalledTimes(1);
    // A mounted observer may re-read once after the clear; that must not become a loop.
    const calls = run.mock.calls.length;
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(run.mock.calls.length).toBe(calls);
    expect(client.getQueryData(['private'])).toBeUndefined();
  });

  it('handles an owner refusal from a mutation once and never replays it', async () => {
    const run = vi.fn(() => Promise.reject(ownerChanged));
    render(scope('a', <Mutation run={run} />));
    client.setQueryData(['private'], 'secret');
    await userEvent.setup().click(screen.getByRole('button'));
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
    expect(run).toHaveBeenCalledTimes(1);
    expect(client.getQueryData(['private'])).toBeUndefined();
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
    await waitFor(() => expect(refresh).toHaveBeenCalledTimes(1));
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
    expect(refresh).not.toHaveBeenCalled();
    expect(client.getQueryData(['private'])).toBe('kept');
  });
});
