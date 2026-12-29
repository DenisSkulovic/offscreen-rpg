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
  live: string | null,
  scripted: string | null,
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
  it('STW-34 STW-72 has no start before there is a maximum', () => {
    server.use(offers('1500000', null), noInspection);
    const { result } = renderScopedHook(() =>
      useStartDraft(OWNER_TAG, ACCOUNT_TAG, null),
    );
    act(() => {
      result.current.change({ premise: 'Fish' });
    });
    expect(result.current.request).toBeNull();
    expect(result.current.maximum).toBeNull();
    expect(result.current.offer.isPending).toBe(true);
  });

  it('STW-72 is live until the scripted run is ticked, and each mode has its own maximum', async () => {
    server.use(noInspection);
    const { result, change } = await filled('1500000', '700000');
    expect(result.current.offered.scripted).toBe(true);
    const live = { mode: 'live', maximum: '1500000', prompt: 'Fish' };
    expect(result.current.request).toEqual(live);
    change({ scripted: true });
    expect(result.current.request).toEqual({
      ...live,
      mode: 'scripted',
      maximum: '700000',
    });
    change({ scripted: false });
    expect(result.current.request).toEqual(live);
  });

  it('STW-48 STW-72 a scripted mode that is refused is not offered, and the address chooses nothing', async () => {
    window.history.replaceState(null, '', '/stories/new?scripted=true');
    server.use(noInspection);
    const { result } = await filled('1500000', null);
    window.history.replaceState(null, '', '/');
    expect(result.current.offered.scripted).toBe(false);
    expect(result.current.request).toMatchObject({ mode: 'live' });
  });

  it('STW-72 where only the scripted mode is offered there is no start until it is ticked', async () => {
    server.use(noInspection);
    const { result, change } = await filled(null, '700000');
    expect(result.current.request).toBeNull();
    expect(result.current.offer.isError).toBe(true);
    change({ scripted: true });
    expect(result.current.request).toMatchObject({
      mode: 'scripted',
      maximum: '700000',
    });
  });

  it('STW-69 STW-72 the next start of a mode carries the maximum its refusal reported, and the other mode its own', async () => {
    server.use(noInspection);
    const outcome = { refused: 'maximum_changed', maximum: '2000000' } as const;
    const last = { mode: 'live', resent: false, outcome } as const;
    const { result, change } = await filled('1500000', '700000', last);
    expect(result.current.outcome).toEqual(outcome);
    expect(result.current.request).toMatchObject({ maximum: '2000000' });
    change({ scripted: true });
    expect(result.current.outcome).toBeNull();
    expect(result.current.request).toMatchObject({ maximum: '700000' });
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
    const { result, change } = await filled('1500000', null, last);
    expect(result.current.writerProblem).toBeNull();
    change({ chosen });
    expect(result.current.writerProblem).toMatch(/unavailable/);
    expect(result.current.outcome).toBeNull();
    const again = await filled('1500000', null, { ...last, resent: true });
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
      const { result, change } = await filled('1500000', null);
      expect(result.current.offered.inspect).toBe(isOffered);
      expect(result.current.request).not.toHaveProperty('inspect');
      change({ inspect: true });
      expect('inspect' in (result.current.request ?? {})).toBe(isOffered);
    },
  );
});
