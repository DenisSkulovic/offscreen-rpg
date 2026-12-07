// Controllable transport under the real fetch callers: every response is released by the test.
import { act, cleanup, render } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, vi } from 'vitest';

export type Call = {
  method: string;
  url: string;
  tag: string;
  signal: AbortSignal | undefined;
  ok(body: unknown, status?: number): Promise<void>;
  fail(status: number, code: string): Promise<void>;
  lose(): Promise<void>;
};

export const flush = () => act(() => new Promise<void>((r) => setTimeout(r, 0)));

export function wire({ honourAbort = true } = {}) {
  const calls: Call[] = [];
  vi.stubGlobal('fetch', (url: string, init: RequestInit = {}) =>
    new Promise<Response>((resolve, reject) => {
      const answer = async (settle: () => void) => {
        settle();
        await flush();
        await flush();
      };
      const json = (status: number, body: unknown) =>
        new Response(JSON.stringify(body), { status });
      if (honourAbort) {
        init.signal?.addEventListener('abort', () =>
          reject(new DOMException('aborted', 'AbortError')),
        );
      }
      calls.push({
        method: init.method ?? 'GET',
        url: String(url),
        tag: (init.headers as Record<string, string>)?.['X-Offscreen-Owner'] ?? '',
        signal: init.signal ?? undefined,
        ok: (body, status = 200) => answer(() => resolve(json(status, body))),
        fail: (status, code) =>
          answer(() => resolve(json(status, { type: 'about:blank', status, code }))),
        lose: () => answer(() => reject(new TypeError('network'))),
      });
    }),
  );
  const find = (method: string, part: string) =>
    calls.filter((c) => c.method === method && c.url.includes(part));
  return {
    calls,
    find,
    log: () => calls.map((c) => `${c.method} ${c.url.replace('/api/stories/', '')}`),
    async next(method: string, part: string, index = 0) {
      await vi.waitFor(() => {
        if (!find(method, part)[index]) throw new Error(`no ${method} ${part} #${index}`);
      });
      return find(method, part)[index]!;
    },
  };
}

/** The browser stream: silent after close, as the real one. `queued` models a frame in flight. */
export class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  async send(data: unknown, queued = false) {
    if (this.closed && !queued) return;
    await act(async () => {
      this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(data) }));
    });
    await flush();
  }
}

export function hook<T>(use: () => T) {
  const box = {} as { current: T };
  function Probe(): ReactNode {
    box.current = use();
    return null;
  }
  return { box, element: <Probe /> };
}

export { render };

afterEach(() => {
  cleanup();
  window.sessionStorage.clear();
  FakeEventSource.opened = [];
  vi.unstubAllGlobals();
});
