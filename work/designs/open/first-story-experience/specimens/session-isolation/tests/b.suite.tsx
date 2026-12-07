/* eslint-disable -- disposable investigation specimen, not product source */
// Experiment B: a definitive session refusal against an asynchronous command continuation.
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { act } from '@testing-library/react';
import type { ComponentType, ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { OWNER, STORY, publication, uuid, view } from '@repo/packages/web/story-play/test/fixtures';
import { flush, hook, render, wire } from './wire';

export const nav = { refresh: vi.fn(), push: vi.fn() };

type Mods = {
  OwnerScope: ComponentType<{ ownerTag: string; children: ReactNode; reload?: () => void }>;
  useCommand: (typeof import('@repo/packages/web/story-play/src/use-command'))['useCommand'];
  useLaunch: (typeof import('@repo/packages/web/stories/src/use-launch'))['useLaunch'];
};

const USER = 'userA';
const KEY = `offscreen.command.${USER}.${STORY}`;
const LAUNCH_KEY = `offscreen.launch.${USER}`;
const decision = {
  purpose: 'decision' as const,
  tuple: { expectedPublicationId: uuid(1), optionOrdinal: 0 },
};
const quote = (total = '12000') => ({
  commandKey: uuid(101),
  quoteToken: 'token-1',
  phaseCaps: { continuation: total },
  total,
  expiresAt: '2030-01-01T00:00:00.000Z',
});
const receipt = { operationId: uuid(101), admissionId: uuid(2), attemptId: uuid(3) };
const launchQuote = {
  launchId: uuid(7),
  quoteToken: 'launch-token',
  phaseCaps: { initialization: '1', opening: '1' },
  total: '2',
  expiresAt: '2030-01-01T00:00:00.000Z',
  effectiveSelection: { kind: 'custom', premise: 'private premise', references: [] },
} as never;

export function suite(label: string, mods: Mods) {
  function mount<T>(use: () => T) {
    const net = wire();
    let client!: QueryClient;
    const Grab = () => ((client = useQueryClient()), null);
    const probe = hook(use);
    render(
      <mods.OwnerScope ownerTag={OWNER} reload={() => {}}>
        <Grab />
        {probe.element}
      </mods.OwnerScope>,
    );
    /** The refusal arrives through a separate read of the same scope. */
    const refuse = async () => {
      await act(async () => {
        await client
          .fetchQuery({ queryKey: ['other'], queryFn: () => Promise.reject({ status: 401 }) })
          .catch(() => {});
      });
    };
    return { net, box: probe.box, refuse, client: () => client };
  }
  const command = () => mount(() => mods.useCommand({ storyId: STORY, userId: USER, ownerTag: OWNER }));
  const launch = () => mount(() => mods.useLaunch({ userId: USER, ownerTag: OWNER }));
  const cached = (client: QueryClient) =>
    client.getQueryCache().getAll().filter((q) => q.state.data !== undefined).length;
  const observe = (name: string, value: unknown) =>
    console.log(`OBSERVED [${label}] ${name}: ${JSON.stringify(value)}`);
  const send = (t: ReturnType<typeof command>, shownTotal = '12000') =>
    act(async () => t.box.current.send({ request: decision, shownTotal }));

  describe(`B ${label}`, () => {
    it('B1 refusal while the quote is pending: no pointer, no PUT', async () => {
      const t = command();
      await send(t);
      const q = await t.net.next('POST', '/quotes');
      await t.refuse();
      await q.ok(quote());
      observe('B1', { requests: t.net.log(), pointer: window.sessionStorage.getItem(KEY) !== null });
      expect(t.net.find('PUT', '/decisions')).toHaveLength(0);
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
    });

    it('B2 no turn of the event loop separates the pointer write from the PUT', async () => {
      const t = command();
      const order: string[] = [];
      const set = window.sessionStorage.setItem.bind(window.sessionStorage);
      vi.spyOn(window.sessionStorage, 'setItem').mockImplementation((k, v) => {
        order.push('pointer');
        queueMicrotask(() => order.push('next microtask'));
        set(k, v);
      });
      const real = globalThis.fetch;
      vi.stubGlobal('fetch', (u: string, i: RequestInit) => {
        if (i.method === 'PUT') order.push('PUT');
        return real(u, i);
      });
      await send(t);
      await (await t.net.next('POST', '/quotes')).ok(quote());
      await t.net.next('PUT', '/decisions');
      await flush();
      observe('B2', order);
      expect(order).toEqual(['pointer', 'PUT', 'next microtask']);
    });

    it('B3/B5 refusal after dispatch, outcome unknown: pointer kept, nothing more sent', async () => {
      const t = command();
      await send(t);
      await (await t.net.next('POST', '/quotes')).ok(quote());
      const put = await t.net.next('PUT', '/decisions');
      await t.refuse();
      await put.lose();
      observe('B3', { requests: t.net.log(), pointer: window.sessionStorage.getItem(KEY) !== null });
      expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
      expect(t.net.find('GET', '/operations')).toHaveLength(0);
    });

    it('B4 late command receipt after refusal: pointer resolved, nothing published', async () => {
      const t = command();
      await send(t);
      await (await t.net.next('POST', '/quotes')).ok(quote());
      const put = await t.net.next('PUT', '/decisions');
      await t.refuse();
      await put.ok(receipt);
      observe('B4', { requests: t.net.log(), pointer: window.sessionStorage.getItem(KEY), cached: cached(t.client()) });
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
      expect(cached(t.client())).toBe(0);
    });

    it('B4b late higher quote after refusal: no private cache write', async () => {
      const t = command();
      await send(t, '1');
      const q = await t.net.next('POST', '/quotes');
      await t.refuse();
      await q.ok(quote('99999'));
      observe('B4b', { cached: cached(t.client()) });
      expect(cached(t.client())).toBe(0);
    });

    it('B4c late launch receipt after refusal: no navigation', async () => {
      nav.push.mockClear();
      const t = launch();
      await act(async () => t.box.current.begin(launchQuote, 'continue'));
      const put = await t.net.next('PUT', '/launches');
      await t.refuse();
      await put.ok({ launchId: uuid(7), storyId: STORY, statusUrl: '/api/x' }, 202);
      observe('B4c', { push: nav.push.mock.calls, pointerKept: window.sessionStorage.getItem(LAUNCH_KEY) !== null });
      expect(window.sessionStorage.getItem(LAUNCH_KEY)).toBeNull();
      expect(nav.push).not.toHaveBeenCalled();
    });

    it('B6 ordinary command and launch are unchanged', async () => {
      nav.push.mockClear();
      const t = command();
      await send(t);
      await (await t.net.next('POST', '/quotes')).ok(quote());
      await (await t.net.next('PUT', '/decisions')).ok(receipt);
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
      expect(t.box.current.notice).toBeNull();
      const l = launch();
      await act(async () => l.box.current.begin(launchQuote, 'continue'));
      await (await l.net.next('PUT', '/launches')).ok({ launchId: uuid(7), storyId: STORY, statusUrl: '/api/x' }, 202);
      expect(nav.push).toHaveBeenCalledWith(`/stories/launches/${uuid(7)}`);
      expect(window.sessionStorage.getItem(LAUNCH_KEY)).toBeNull();
    });

    it('B7 (observation) PUT refused with 409 web_owner_changed: what stays behind', async () => {
      const t = command();
      await send(t);
      await (await t.net.next('POST', '/quotes')).ok(quote());
      await (await t.net.next('PUT', '/decisions')).fail(409, 'web_owner_changed');
      observe('B7 pointer kept for a command the guard never admitted', window.sessionStorage.getItem(KEY) !== null);
    });
  });
}
