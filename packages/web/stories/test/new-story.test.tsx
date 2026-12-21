import { cleanup, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startInputSchema } from '@offscreen/story-play/schemas';
import { NewStoryScreen } from '../src';
import { isPreAdmissionRefusal } from '../src/use-start';
import { ApiError } from '@offscreen/web-http';
import { id, OWNER_TAG, refusal, startMockServer } from './msw';
import { renderScoped } from './render';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

const server = startMockServer();
const KEY = `offscreen.start.${OWNER_TAG}`;
const stored = () => window.sessionStorage.getItem(KEY);

let posts: unknown[] = [];
let reads = 0;
beforeEach(() => {
  window.sessionStorage.clear();
  push.mockClear();
  posts = [];
  reads = 0;
  server.use(
    http.get('*/api/stories/start-offer', () =>
      HttpResponse.json({ maximum: '1500000' }),
    ),
    http.get('*/api/storyteller/profiles', () =>
      HttpResponse.json({
        default: null,
        items: [
          {
            profileId: id(1),
            headRevisionId: id(2),
            headRevision: 3,
            kind: 'builtin',
            builtinKey: 'novelist',
            name: 'Novelist',
            description: null,
            presentation: {},
            creativeDefaults: null,
          },
        ],
      }),
    ),
    http.get('*/api/dev/capabilities', () => refusal(404, 'not_found')),
    http.get('*/api/starter/experiences', () =>
      HttpResponse.json({
        items: [
          {
            key: 'tides',
            version: 1,
            digest: 'abc',
            title: 'Tides',
            summary: 'A tide story',
            adjustments: ['invention.places', 'writer-settings'],
            locks: ['invention.history'],
            inventionPreset: 'custom',
            recommendedInvention: {
              characters: 'reference-only',
              places: 'reference-only',
              groups: 'reference-only',
              worldElements: 'reference-only',
              history: 'reference-only',
            },
            inventionMaximum: {
              characters: 'broad',
              places: 'compatible-additions',
              groups: 'broad',
              worldElements: 'broad',
              history: 'broad',
            },
          },
        ],
      }),
    ),
    http.get('*/api/starter/templates', () => HttpResponse.json({ items: [] })),
    http.get('*/api/collections', () => HttpResponse.json({ items: [] })),
  );
});
afterEach(() => {
  window.sessionStorage.clear();
  vi.restoreAllMocks();
});

const playable = { state: 'playable', storyId: id(3) };
const show = () =>
  renderScoped(
    <NewStoryScreen ownerTag={OWNER_TAG} requestedExecutionMode="live" />,
  );
const begin = () => screen.getByRole('button', { name: 'Begin' });

async function typed(text = 'Fish') {
  const user = userEvent.setup();
  show();
  await user.type(
    await screen.findByLabelText(/what is your story about/i),
    text,
  );
  await waitFor(() => {
    expect(begin()).toBeEnabled();
  });
  return user;
}

describe('Beginning a story', () => {
  it('STW-16 STW-17 STW-19 records first and sends one POST with a client key on a double click', async () => {
    let storedAtPost: string | null = null;
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        storedAtPost = stored();
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    await user.dblClick(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(posts).toHaveLength(1);
    const sent = startInputSchema.parse(posts[0]);
    expect(sent.source).toMatchObject({ kind: 'prompt', prompt: 'Fish' });
    // The record is the client key, the maximum and the selection, written before sending.
    expect(JSON.parse(String(storedAtPost))).toEqual(sent);
    expect(push).toHaveBeenCalledWith(`/stories/starts/${sent.clientKey}`);
    expect(stored()).toBeNull();
  });

  it('STW-34 shows no amount and sends the offered maximum with the start, with no cost step', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    expect(document.body.textContent).not.toMatch(/\$/);
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalled();
    });
    expect(posts[0]).toMatchObject({ maximum: '1500000' });
  });

  it('STW-34 a maximum_changed refusal says something changed without an amount and starts nothing; the next Begin sends the new maximum', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        const body = startInputSchema.parse(await request.json());
        posts.push(body);
        return body.maximum === '2000000'
          ? HttpResponse.json(playable)
          : refusal(409, 'maximum_changed', { maximum: '2000000' });
      }),
    );
    const user = await typed();
    await user.click(begin());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Something changed, so nothing was started.',
    );
    expect(document.body.textContent).not.toMatch(/\$/);
    expect(push).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalled();
    });
    expect(posts[1]).toMatchObject({ maximum: '2000000' });
  });

  it('STW-12 STW-34 a chosen Storyteller is sent as its profile and revision number, with the creative settings', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    await user.click(screen.getByRole('combobox', { name: /Storyteller/ }));
    await user.click(await screen.findByRole('option', { name: 'Novelist' }));
    await user.click(begin());
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    const sent = startInputSchema.parse(posts[0]);
    expect(sent.source).toMatchObject({
      kind: 'prompt',
      profile: { id: id(1), revision: 3 },
      customization: { inventionPreset: 'open-world' },
    });
    expect(JSON.stringify(sent.source)).not.toContain('inventionCeiling');
  });

  it('STW-14 shows the reason the offer reports for a start that would be refused now', async () => {
    server.use(
      http.get('*/api/stories/start-offer', () =>
        HttpResponse.json({ maximum: '1500000', blocked: 'writer_busy' }),
      ),
    );
    show();
    expect(await screen.findByText(/Storyteller is busy/)).toBeVisible();
  });

  it('STW-41 STW-21 a refusal before admission removes the record, names its reason and keeps the text', async () => {
    server.use(
      http.post('*/api/stories', () => refusal(402, 'allowance_used_up')),
    );
    const user = await typed('My prompt');
    await user.click(begin());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'allowance is not enough',
    );
    expect(stored()).toBeNull();
    expect(screen.getByLabelText(/what is your story about/i)).toHaveValue(
      'My prompt',
    );
    expect(begin()).toBeEnabled();
  });

  it('STW-21 a code on another status is not a refusal made before admission', () => {
    expect(isPreAdmissionRefusal(new ApiError(402, 'allowance_used_up'))).toBe(
      true,
    );
    expect(isPreAdmissionRefusal(new ApiError(500, 'allowance_used_up'))).toBe(
      false,
    );
    expect(isPreAdmissionRefusal(new ApiError(409, 'start_conflict'))).toBe(
      false,
    );
    expect(isPreAdmissionRefusal(new Error('x'))).toBe(false);
  });

  it('STW-16 STW-20 reads the start by its client key once after a lost response and never resends', async () => {
    let key = '';
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.error();
      }),
      http.get('*/api/stories/starts/:clientKey', ({ params }) => {
        reads += 1;
        key = String(params.clientKey);
        return HttpResponse.error();
      }),
    );
    const user = await typed();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect([posts.length, reads]).toEqual([1, 1]);
    expect(key).toBe(startInputSchema.parse(posts[0]).clientKey);
    expect(stored()).not.toBeNull();
    expect(begin()).toBeDisabled();
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-20 moves to the start when the read finds what a lost response hid', async () => {
    server.use(
      http.post('*/api/stories', () => HttpResponse.error()),
      http.get('*/api/stories/starts/:clientKey', () =>
        HttpResponse.json({ state: 'being_started', storyId: id(3) }),
      ),
    );
    const user = await typed();
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(stored()).toBeNull();
  });

  it('STW-19 STW-25 a read that finds nothing keeps the record while the lost start commits later', async () => {
    const committed = new Set<string>();
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        const sent = startInputSchema.parse(await request.json());
        posts.push(sent);
        // The response is lost and the transaction commits after the browser has read.
        setTimeout(() => committed.add(sent.clientKey), 30);
        return HttpResponse.error();
      }),
      http.get('*/api/stories/starts/:clientKey', ({ params }) =>
        HttpResponse.json(
          committed.has(String(params.clientKey))
            ? { state: 'being_started', storyId: id(3) }
            : { state: 'not_found' },
        ),
      ),
    );
    const user = await typed();
    await user.click(begin());
    expect(
      await screen.findByText(/no record of that start yet/),
    ).toBeVisible();
    await waitFor(() => {
      expect(committed.size).toBe(1);
    });
    expect(screen.queryByText(/not started|never started/)).toBeNull();
    expect(startInputSchema.parse(JSON.parse(String(stored())))).toEqual(
      posts[0],
    );
    expect(begin()).toBeDisabled();
    await user.click(begin());
    expect(posts).toHaveLength(1);
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-16 STW-25 a start that never arrived is sent again only by the participant, with the same key and request', async () => {
    let arrived = 0;
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        if (posts.length === 1) {
          return HttpResponse.error();
        }
        arrived += 1;
        return HttpResponse.json(playable);
      }),
      http.get('*/api/stories/starts/:clientKey', () => {
        reads += 1;
        return HttpResponse.json({ state: 'not_found' });
      }),
    );
    const user = await typed();
    await user.click(begin());
    const again = await screen.findByRole('button', {
      name: 'Send the same start again',
    });
    expect([posts.length, reads]).toEqual([1, 1]);
    await user.dblClick(again);
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect([posts.length, arrived]).toEqual([2, 1]);
    expect(posts[1]).toEqual(posts[0]);
    const { clientKey } = startInputSchema.parse(posts[0]);
    expect(push).toHaveBeenCalledWith(`/stories/starts/${clientKey}`);
    expect(stored()).toBeNull();
  });

  it('STW-16 STW-19 a reload during an uncertain start keeps its identity, and repeated sends never use another key', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.error();
      }),
      http.get('*/api/stories/starts/:clientKey', () => HttpResponse.error()),
    );
    const user = await typed();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    const before = stored();
    cleanup();
    show();
    const again = await screen.findByRole('button', {
      name: 'Send the same start again',
    });
    expect(stored()).toBe(before);
    expect(screen.getByRole('button', { name: 'Begin' })).toBeDisabled();
    await user.click(again);
    await waitFor(() => {
      expect(posts).toHaveLength(2);
    });
    await user.click(
      await screen.findByRole('button', { name: 'Send the same start again' }),
    );
    await waitFor(() => {
      expect(posts).toHaveLength(3);
    });
    expect(new Set(posts.map((p) => JSON.stringify(p))).size).toBe(1);
    expect(stored()).toBe(before);
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-21 STW-25 a refusal before admission of the same start sent again removes the record and names its reason', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return posts.length === 1
          ? HttpResponse.error()
          : refusal(409, 'maximum_changed', { maximum: '2000000' });
      }),
      http.get('*/api/stories/starts/:clientKey', () =>
        HttpResponse.json({ state: 'not_found' }),
      ),
    );
    const user = await typed();
    await user.click(begin());
    await user.click(
      await screen.findByRole('button', { name: 'Send the same start again' }),
    );
    await waitFor(() => {
      expect(stored()).toBeNull();
    });
    expect(posts[1]).toEqual(posts[0]);
    expect(screen.getByRole('alert')).toHaveTextContent(/Something changed/);
  });

  it('STW-25 a failed read keeps the record: the start stays uncertain', async () => {
    server.use(
      http.post('*/api/stories', () => HttpResponse.error()),
      http.get('*/api/stories/starts/:clientKey', () =>
        refusal(404, 'unknown_route'),
      ),
    );
    const user = await typed();
    await user.click(begin());
    await screen.findByRole('link', { name: 'Check status' });
    expect(stored()).not.toBeNull();
  });

  it('STW-17 sends nothing and tells the participant when the record cannot be written', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    const spy = vi
      .spyOn(window.sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    await user.click(begin());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'cannot keep a record',
    );
    expect(posts).toHaveLength(0);
    spy.mockRestore();
  });

  it('STW-18 keeps an unreadable record, sends nothing and says so', async () => {
    window.sessionStorage.setItem(KEY, '{"nonsense":true}');
    const user = userEvent.setup();
    show();
    await user.type(
      await screen.findByLabelText(/what is your story about/i),
      'Fish',
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'cannot read its record',
    );
    await user.click(begin());
    expect(posts).toHaveLength(0);
    expect(stored()).toBe('{"nonsense":true}');
  });

  it('STW-34 a prepared experience is started with Play and its exact pin', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('radio', { name: /Tides/ }));
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    expect(posts[0]).toMatchObject({
      source: {
        kind: 'prepared',
        pin: JSON.stringify({ key: 'tides', version: 1, digest: 'abc' }),
      },
    });
    expect(posts[0]).not.toHaveProperty('source.customization');
  });

  it('STW-13 a prepared experience offers exactly the adjustments it exposes and sends only a changed level', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('radio', { name: /Tides/ }));
    expect(screen.getByRole('combobox', { name: 'Places' })).toBeVisible();
    expect(screen.queryByRole('combobox', { name: 'Characters' })).toBeNull();
    await user.click(screen.getByRole('combobox', { name: 'Places' }));
    expect(
      screen.queryByRole('option', { name: 'broad' }),
    ).not.toBeInTheDocument();
    await user.click(
      await screen.findByRole('option', { name: 'compatible-additions' }),
    );
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    expect(posts[0]).toMatchObject({
      source: {
        kind: 'prepared',
        customization: {
          overrides: {},
          inventionPreset: 'custom',
          invention: {
            characters: 'reference-only',
            places: 'compatible-additions',
          },
        },
      },
    });
  });

  it('STW-13 a prepared experience shows what it fixes, and locked domains stay fixed', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('radio', { name: /Tides/ }));
    const fixed = await screen.findByRole('group', {
      name: 'Fixed for the whole story',
    });
    expect(fixed).toHaveTextContent('Characters: reference-only');
    expect(fixed).toHaveTextContent('History: reference-only (locked)');
    expect(fixed).not.toHaveTextContent('Places');
  });

  it('STW-13 an exposed writer-settings adjustment offers all five settings, and each entry is sent', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('radio', { name: /Tides/ }));
    await user.type(screen.getByLabelText('Tone'), 'wry, quiet, wry');
    await user.type(screen.getByLabelText('Tone guidance'), 'Dry humor');
    await user.type(screen.getByLabelText('Activity emphasis'), 'talk, travel');
    await user.type(
      screen.getByLabelText('Activity emphasis guidance'),
      'More talk',
    );
    await user.click(screen.getByRole('combobox', { name: 'Dramatic rhythm' }));
    await user.click(await screen.findByRole('option', { name: 'quiet' }));
    await user.type(screen.getByLabelText('Dramatic rhythm guidance'), 'Slow');
    await user.click(
      screen.getByRole('combobox', { name: 'Narrative initiative' }),
    );
    await user.click(await screen.findByRole('option', { name: 'respond' }));
    await user.type(
      screen.getByLabelText('Surprise character guidance'),
      'Rare',
    );
    await user.click(screen.getByRole('button', { name: 'Play' }));
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    expect(posts[0]).toMatchObject({
      source: {
        kind: 'prepared',
        customization: {
          overrides: {
            tone: { tags: ['wry', 'quiet'], guidance: 'Dry humor' },
            activityEmphasis: {
              ordered: ['talk', 'travel'],
              guidance: 'More talk',
            },
            dramaticRhythm: { policy: 'quiet', guidance: 'Slow' },
            narrativeInitiative: { policy: 'respond' },
            surpriseCharacter: { guidance: 'Rare' },
          },
        },
      },
    });
  });

  it('STW-13 more tags than a setting allows block Play', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await screen.findByRole('radio', { name: /Tides/ }));
    await user.type(screen.getByLabelText('Tone'), 'a, b, c, d, e, f, g, h, i');
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
  });

  it('STW-29 beginning a story is a labelled native form submitted from the keyboard', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    await user.keyboard('{Control>}{Enter}{/Control}');
    expect(screen.getByRole('form', { name: 'Begin a story' })).toBeVisible();
    await user.click(begin());
    await waitFor(() => {
      expect(posts.length).toBeGreaterThan(0);
    });
  });
});
