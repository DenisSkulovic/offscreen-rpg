import { act, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  id,
  offers,
  ACCOUNT_TAG,
  OWNER_TAG,
  profile,
  refusal,
} from '../../test/fixtures/api';
import { renderScopedHook } from '../../test/fixtures/render';
import { server } from '../../test/server';
import type { LastStart, StartDraft } from '../start.types';
import { useStartDraft } from './use-start-draft';

const inspection = (body: () => Response) =>
  http.get('*/api/dev/capabilities', body);
const noInspection = inspection(() => refusal(404, 'not_found'));

/** The form's hook with a Story Prompt, after both offers and the capabilities were answered. */
async function filled(
  live: boolean,
  scripted: Parameters<typeof offers>[1],
  last: LastStart | null = null,
) {
  server.use(offers(live, scripted));
  const { client, result } = renderScopedHook(() =>
    useStartDraft(OWNER_TAG, ACCOUNT_TAG, last),
  );
  const change = (patch: Partial<StartDraft>) => {
    act(() => {
      result.current.change(patch);
    });
  };
  change({ premise: 'Fish' });
  await waitFor(() => {
    expect(client.getQueryCache().getAll()).toHaveLength(3);
    expect(client.isFetching()).toBe(0);
  });
  return { result, change };
}

describe('useStartDraft', () => {
  it('STW-34 STW-72 has no start before the offer is read', () => {
    server.use(offers(true, false), noInspection);
    const { result } = renderScopedHook(() =>
      useStartDraft(OWNER_TAG, ACCOUNT_TAG, null),
    );
    act(() => {
      result.current.change({ premise: 'Fish' });
    });
    expect(result.current.request).toBeNull();
    expect(result.current.ready).toBe(false);
    expect(result.current.offer.isPending).toBe(true);
  });

  it('STW-72 is live until the scripted run is ticked, and then it is scripted', async () => {
    server.use(noInspection);
    const { result, change } = await filled(true, true);
    expect(result.current.offered.scripted).toBe(true);
    const live = { mode: 'live', prompt: 'Fish' };
    expect(result.current.request).toEqual(live);
    change({ scripted: true });
    expect(result.current.request).toEqual({
      ...live,
      mode: 'scripted',
    });
    change({ scripted: false });
    expect(result.current.request).toEqual(live);
  });

  it('STW-48 STW-72 a scripted mode that is refused is not offered, and the address chooses nothing', async () => {
    window.history.replaceState(null, '', '/stories/new?scripted=true');
    server.use(noInspection);
    const { result } = await filled(true, false);
    window.history.replaceState(null, '', '/');
    expect(result.current.offered.scripted).toBe(false);
    expect(result.current.request).toMatchObject({ mode: 'live' });
  });

  it('STW-72 where only the scripted mode is offered there is no start until it is ticked', async () => {
    server.use(noInspection);
    const { result, change } = await filled(false, true);
    expect(result.current.request).toBeNull();
    expect(result.current.offer.isError).toBe(true);
    change({ scripted: true });
    expect(result.current.request).toMatchObject({
      mode: 'scripted',
    });
  });

  it('STW-48 STW-142 a mode refused for money is still offered, and has no start', async () => {
    server.use(noInspection);
    const { result, change } = await filled(true, 'writing_paused');
    expect(result.current.offered.scripted).toBe(true);
    expect(result.current.refusal).toBeNull();
    change({ scripted: true });
    expect(result.current.refusal).toBe('writing_paused');
    expect(result.current.ready).toBe(false);
    expect(result.current.request).toBeNull();
  });

  it('STW-14 STW-74 an unavailable Storyteller is a problem of the picker while it is chosen, unless the start was sent again', async () => {
    server.use(noInspection);
    const chosen = { profile: profile(1, 'Novelist'), prompt: 'Mine' };
    const last = {
      mode: 'live',
      profileId: id(1),
      resent: false,
      outcome: { refused: 'profile_unavailable' },
    } as const;
    const { result, change } = await filled(true, false, last);
    expect(result.current.writerProblem).toBeNull();
    change({ chosen });
    expect(result.current.writerProblem).toMatch(/unavailable/);
    expect(result.current.outcome).toBeNull();
    const again = await filled(true, false, { ...last, resent: true });
    again.change({ chosen });
    expect(again.result.current.writerProblem).toBeNull();
    expect(again.result.current.outcome).toEqual(last.outcome);
  });

  it.each([
    ['reports it', () => HttpResponse.json({ inspect: true }), true],
    ['denies it', () => HttpResponse.json({ inspect: false }), false],
    ['does not answer', () => refusal(500, 'internal_error'), false],
  ])(
    'STW-48 where the server %s, inspection is offered and sent only when ticked',
    async (_name, body, isOffered) => {
      server.use(inspection(body));
      const { result, change } = await filled(true, false);
      expect(result.current.offered.inspect).toBe(isOffered);
      expect(result.current.request).not.toHaveProperty('inspect');
      change({ inspect: true });
      expect('inspect' in (result.current.request ?? {})).toBe(isOffered);
    },
  );
});
