/**
 * Shared synthetic fixture for browser-owner tests (NEXT-E1-08 T04; reused by
 * NEXT-E1-09..15). Explicit factories only: no default owner, no global fetch
 * rewrite. Tests install fetch themselves with `vi.stubGlobal('fetch', ...)`.
 * Tags and ids are deterministic and synthetic; nothing touches the network.
 */
import { createBrowserQueryClient } from '@/src/shared/api/query-client';
import {
  associateClientFence,
  createOwnerFence,
  type OwnerFence,
  type OwnerRef,
} from '@/src/shared/api/web-owner';
import {
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
  registerOwnerCoordinator,
  type OwnerEndReason,
  type OwnerTransportCoordinator,
} from '@/src/shared/api/web-transport';

/** Deterministic synthetic tags. `seed` is one hex digit. */
export const playerTag = (seed = 'a') => `v1.player.${seed.repeat(64)}`;
export const staffTag = (seed = 'b') => `v1.staff.${seed.repeat(64)}`;
export const playerRef = (seed = 'a'): OwnerRef => ({ purpose: 'player', tag: playerTag(seed) });
export const staffRef = (seed = 'b'): OwnerRef => ({ purpose: 'staff', tag: staffTag(seed) });

/** Fresh fence + QueryClient explicitly associated, plus an initial active capture. */
export function makeBoundOwner(ref: OwnerRef = playerRef()) {
  const fence = createOwnerFence(ref);
  const queryClient = createBrowserQueryClient();
  associateClientFence(queryClient, fence);
  return { fence, queryClient, capture: fence.capture() };
}

/** Marked guarded response. `owner: null` omits the owner header; `marked: false` omits the marker. */
export function markedResponse(
  tag: string | null,
  init: { status?: number; body?: unknown; marked?: boolean; headers?: Record<string, string> } = {},
): Response {
  const headers = new Headers(init.headers);
  if (init.marked !== false) headers.set(WEB_V1_PROTOCOL_HEADER, '1');
  if (tag !== null) headers.set(WEB_V1_OWNER_HEADER, tag);
  const status = init.status ?? 200;
  const body = init.body === undefined ? (status === 204 ? null : '{}') : JSON.stringify(init.body);
  return new Response(status === 204 ? null : body, { status, headers });
}

export type FetchCall = Readonly<{ url: string; method: string; ownerHeader: string | null }>;

/** Records outgoing calls; `respond` maps a call to a Response (or throws / returns a promise). */
export function makeFetchStub(
  respond: (call: FetchCall, index: number) => Response | Promise<Response>,
) {
  const calls: FetchCall[] = [];
  const stub = (input: RequestInfo | URL, init?: RequestInit) => {
    const call: FetchCall = {
      url: String(input),
      method: init?.method ?? 'GET',
      ownerHeader: new Headers(init?.headers).get(WEB_V1_OWNER_HEADER),
    };
    calls.push(call);
    return Promise.resolve(respond(call, calls.length - 1));
  };
  return { stub: stub as typeof fetch, calls };
}

export function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Register a spy coordinator for a fence; `mounted` defaults to just that fence. */
export function registerTestCoordinator(fence: OwnerFence, mounted: () => OwnerFence[] = () => [fence]) {
  const ended: Array<{ fence: OwnerFence; reason: OwnerEndReason }> = [];
  const navigations: string[] = [];
  const hints: string[] = [];
  const coordinator: OwnerTransportCoordinator = {
    mountedFences: mounted,
    ownerEnded: (f, reason) => ended.push({ fence: f, reason }),
    navigate: (destination) => navigations.push(destination),
    lifecycleHint: (kind, phase) => hints.push(`${kind}:${phase}`),
  };
  const unregister = registerOwnerCoordinator(fence, coordinator);
  return { ended, navigations, hints, unregister };
}

/** Let pending microtasks and already-resolved promises settle. */
export async function flush(times = 10) {
  for (let i = 0; i < times; i += 1) await Promise.resolve();
}
