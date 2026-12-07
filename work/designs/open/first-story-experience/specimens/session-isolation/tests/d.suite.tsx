/* eslint-disable -- disposable investigation specimen, not product source */
// Experiment D: custody of the persisted LaunchPointer and CommandPointer.
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, cleanup } from '@testing-library/react';
import { Component, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useLaunch } from '@repo/packages/web/stories/src/use-launch';
import { useLaunchStatus } from '@repo/packages/web/stories/src/use-launch-status';
import { useCommand } from '@repo/packages/web/story-play/src/use-command';
import { STORY, publication, uuid, view } from '@repo/packages/web/story-play/test/fixtures';
import { hook, render, wire } from './wire';

const TAG_1 = 'v1.player.first-session';
const TAG_2 = 'v1.player.second-session';
const key = (user = 'userA', story = STORY) => `offscreen.command.${user}.${story}`;
const decision = { purpose: 'decision' as const, tuple: { expectedPublicationId: uuid(1), optionOrdinal: 0 } };
const quote = (n = 101) => ({
  commandKey: uuid(n),
  quoteToken: `token-${n}`,
  phaseCaps: { continuation: '12000' },
  total: '12000',
  expiresAt: '2030-01-01T00:00:00.000Z',
});
const receipt = (n = 101) => ({ operationId: uuid(n), admissionId: uuid(2), attemptId: uuid(3) });
const pointer = (n = 101) => JSON.stringify({
  kind: 'decision', operationId: uuid(n), storyId: STORY, initiatingUserId: 'userA',
  createdAt: '2026-12-07T00:00:00.000Z', request: decision, quoteToken: `token-${n}`,
});

export function suite(label: string) {
  const observe = (name: string, value: unknown) => console.log(`OBSERVED [${label}] ${name}: ${JSON.stringify(value)}`);
  const newClient = () => new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  function mount<T>(use: () => T, client = newClient()) {
    const probe = hook(use);
    const view_ = render(<QueryClientProvider client={client}>{probe.element}</QueryClientProvider>);
    return { box: probe.box, unmount: view_.unmount, client };
  }
  const command = (user = 'userA', tag = TAG_1, client?: QueryClient) =>
    mount(() => useCommand({ storyId: STORY, userId: user, ownerTag: tag }), client);
  const send = (t: ReturnType<typeof command>) => act(async () => t.box.current.send({ request: decision, shownTotal: '12000' }));
  const state = (t: ReturnType<typeof command>) => ({
    blocked: t.box.current.blocked,
    checkStatusOffered: t.box.current.pointer !== null,
    notice: t.box.current.notice,
  });

  describe(`D ${label}`, () => {
    it('valid unresolved pointer: blocked, nothing sent', async () => {
      window.sessionStorage.setItem(key(), pointer());
      const net = wire();
      const t = command();
      await send(t);
      expect(state(t)).toMatchObject({ blocked: true, checkStatusOffered: true });
      expect(net.calls).toHaveLength(0);
    });

    for (const [name, raw] of [
      ['invalid JSON', '{not json'],
      ['JSON null', 'null'],
      ['wrong shape', '{}'],
      ['wrong shape with an id', JSON.stringify({ operationId: uuid(101) })],
    ] as const) {
      it(`${name}: nothing sent, record kept, and the player is told`, async () => {
        window.sessionStorage.setItem(key(), raw);
        const net = wire();
        const t = command();
        await send(t);
        const seen = { ...state(t), requests: net.calls.length, kept: window.sessionStorage.getItem(key()) === raw };
        if (seen.checkStatusOffered) {
          await act(async () => t.box.current.checkStatus());
          const call = net.calls[0];
          Object.assign(seen, { statusRequest: call?.url.split('/').pop() ?? null });
          if (call) {
            await call.fail(404, 'not_available');
            const story = net.calls[1];
            if (story) await story.ok(view('a', publication(1, 'x')));
          }
          Object.assign(seen, { afterCheck: t.box.current.notice, keptAfterCheck: window.sessionStorage.getItem(key()) !== null });
        }
        observe(name, seen);
        expect(net.find('PUT', '/')).toHaveLength(0);
        expect(seen.kept).toBe(true);
        // An unreadable record must not leave enabled controls that silently do nothing.
        expect(seen.blocked).toBe(true);
      });
    }

    it('another user and another story read nothing', async () => {
      window.sessionStorage.setItem(key(), pointer());
      wire();
      expect(command('userB').box.current.pointer).toBeNull();
      window.sessionStorage.clear();
      window.sessionStorage.setItem(key('userA', uuid(9)), pointer());
      expect(command().box.current.pointer).toBeNull();
    });

    it('storage read fails while a record exists: no overwrite, no PUT', async () => {
      window.sessionStorage.setItem(key(), pointer(50));
      const get = vi.spyOn(window.sessionStorage, 'getItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      const net = wire();
      const t = command();
      await send(t);
      if (net.calls[0]) await net.calls[0].ok(quote());
      get.mockRestore();
      const seen = { puts: net.find('PUT', '/').length, overwritten: !window.sessionStorage.getItem(key())?.includes('token-50'), notice: t.box.current.notice };
      observe('read failure', seen);
      expect(seen.puts).toBe(0);
      expect(seen.overwritten).toBe(false);
    });

    it('storage write fails: no PUT', async () => {
      vi.spyOn(window.sessionStorage, 'setItem').mockImplementation(() => {
        throw new Error('QuotaExceededError');
      });
      const net = wire();
      const t = command();
      await send(t);
      await (await net.next('POST', '/quotes')).ok(quote());
      expect(net.find('PUT', '/')).toHaveLength(0);
      expect(t.box.current.notice).toBe('storage_unavailable');
    });

    it('storage removal fails after a receipt: no resend', async () => {
      const net = wire();
      const t = command();
      await send(t);
      await (await net.next('POST', '/quotes')).ok(quote());
      vi.spyOn(window.sessionStorage, 'removeItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      await (await net.next('PUT', '/decisions')).ok(receipt());
      await send(t);
      observe('removal failure after receipt', { ...state(t), puts: net.find('PUT', '/').length });
      expect(net.find('PUT', '/')).toHaveLength(1);
    });

    it('(observation) removal failure on the launch status screen', async () => {
      window.sessionStorage.setItem('offscreen.launch.userA', JSON.stringify({ operationId: uuid(7), selection: { kind: 'prepared' } }));
      const remove = vi.spyOn(window.sessionStorage, 'removeItem').mockImplementation(() => {
        throw new Error('SecurityError');
      });
      const net = wire();
      const crashed: string[] = [];
      vi.spyOn(console, 'error').mockImplementation(() => {});
      class Boundary extends Component<{ children: ReactNode }, { failed: boolean }> {
        state = { failed: false };
        static getDerivedStateFromError = () => ({ failed: true });
        componentDidCatch(error: Error) {
          crashed.push(error.message);
        }
        render = () => (this.state.failed ? null : this.props.children);
      }
      const probe = hook(() => useLaunchStatus({ launchId: uuid(7), userId: 'userA', ownerTag: TAG_1 }));
      render(
        <QueryClientProvider client={newClient()}>
          <Boundary>{probe.element}</Boundary>
        </QueryClientProvider>,
      );
      await (await net.next('GET', '/launches')).fail(404, 'launch_not_admitted');
      observe('launch status screen with failing removal', { crashedWith: crashed });
      remove.mockRestore();
    });

    it('(observation) wrong-shaped launch record on its status screen', async () => {
      window.sessionStorage.setItem('offscreen.launch.userA', JSON.stringify({ operationId: uuid(7) }));
      wire();
      vi.spyOn(console, 'error').mockImplementation(() => {});
      let thrown: string | null = null;
      try {
        mount(() => useLaunchStatus({ launchId: uuid(7), userId: 'userA', ownerTag: TAG_1 }));
      } catch (error) {
        thrown = (error as Error).message;
      }
      observe('wrong-shaped launch record, render', { thrown });
    });

    it('(observation) unreadable launch record on the creation screen', async () => {
      window.sessionStorage.setItem('offscreen.launch.userA', '{not json');
      const net = wire();
      vi.doMock('next/navigation', () => ({ useRouter: () => ({ push() {} }) }));
      const t = mount(() => useLaunch({ userId: 'userA', ownerTag: TAG_1 }));
      await act(async () => t.box.current.begin({ launchId: uuid(7), quoteToken: 'q', effectiveSelection: {} } as never, 'continue'));
      observe('unreadable launch record', {
        buttonDisabledByPointer: t.box.current.pointer !== null,
        requestsAfterBegin: net.calls.length,
        outcome: t.box.current.outcome,
      });
    });

    it('a second screen of the same tab cannot overwrite an unresolved command', async () => {
      const net = wire();
      const client = newClient();
      const first = command('userA', TAG_1, client);
      await send(first);
      const q1 = await net.next('POST', '/quotes', 0);
      first.unmount(); // navigate to the Journal and back while the quote is read
      const second = command('userA', TAG_1, client);
      await send(second);
      const q2 = await net.next('POST', '/quotes', 1);
      await q1.ok(quote(101));
      await q2.ok(quote(102));
      const seen = {
        puts: net.find('PUT', '/').map((c) => c.url.slice(-3)),
        recorded: JSON.parse(window.sessionStorage.getItem(key())!).operationId.slice(-3),
      };
      observe('two screens', seen);
      expect(seen.puts).toHaveLength(1);
      expect(seen.recorded).toBe(seen.puts[0]);
    });

    it('same-user re-login reads the original operation under the new tag; no tag at rest', async () => {
      const net = wire();
      const t = command('userA', TAG_1);
      await send(t);
      await (await net.next('POST', '/quotes')).ok(quote());
      await (await net.next('PUT', '/decisions')).lose();
      await (await net.next('GET', '/operations')).lose();
      expect(window.sessionStorage.getItem(key())).not.toContain('v1.player');
      cleanup();
      const again = command('userA', TAG_2);
      await act(async () => again.box.current.checkStatus());
      const status = await net.next('GET', '/operations', 1);
      expect(status.tag).toBe(TAG_2);
      expect(status.url).toContain(uuid(101));
      expect(command('userB', TAG_2).box.current.pointer).toBeNull();
    });

    it('a late receipt of an older operation leaves a newer record alone', async () => {
      const net = wire();
      const t = command();
      await send(t);
      await (await net.next('POST', '/quotes')).ok(quote());
      const put = await net.next('PUT', '/decisions');
      window.sessionStorage.setItem(key(), pointer(202));
      await put.ok(receipt());
      expect(window.sessionStorage.getItem(key())).toContain('token-202');
    });

    it('(observation) a command that was never admitted, story unchanged', async () => {
      window.sessionStorage.setItem(key(), pointer());
      const net = wire();
      const t = command();
      const notices: unknown[] = [];
      for (let i = 0; i < 3; i += 1) {
        await act(async () => t.box.current.checkStatus());
        await (await net.next('GET', '/operations', i)).fail(404, 'not_available');
        const stories = () => net.calls.filter((c) => c.url.endsWith(STORY));
        await vi.waitFor(() => expect(stories().length).toBeGreaterThan(i));
        await stories()[i]!.ok(view('a', publication(1, 'x')));
        notices.push(t.box.current.notice);
      }
      observe('never admitted, three checks', { notices, stillBlocked: t.box.current.blocked });
    });
  });
}
