import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { startInputSchema } from '@offscreen/story-play/schemas';
import {
  catalogue,
  collectionsAnswer,
  id,
  OWNER_TAG,
  profile,
  profilesAnswer,
  RECORD_KEY,
  refusal,
  storedRecord as stored,
  templates,
} from '../../test/fixtures/api';
import { closed, renderScoped, write } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { PREMISE_LIMIT } from '../premise';
import { NewStoryScreen } from './new-story-screen';

const push = vi.fn();
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

let posts: unknown[] = [];
let reads = 0;
beforeEach(() => {
  posts = [];
  reads = 0;
  server.use(
    http.get('*/api/stories/start-offer', () =>
      HttpResponse.json({ maximum: '1500000' }),
    ),
    profilesAnswer(catalogue()),
    http.get('*/api/dev/capabilities', () => refusal(404, 'not_found')),
    http.get('*/api/starter/templates', () =>
      HttpResponse.json({ items: templates() }),
    ),
    collectionsAnswer,
  );
});

const playable = { state: 'playable', storyId: id(3) };
const show = () => renderScoped(<NewStoryScreen ownerTag={OWNER_TAG} />);
const begin = () => screen.getByRole('button', { name: 'Begin' });
const prompt = () =>
  screen.getByRole('textbox', { name: 'What is your story about?' });
const button = (name: string) => screen.findByRole('button', { name });
const dialogNamed = async (name: string) =>
  within(await screen.findByRole('dialog', { name }));
/** Answers each start with `answer`, and records its body. */
const onStart = (
  answer: () => Response = () => HttpResponse.json(playable),
) => {
  server.use(
    http.post('*/api/stories', async ({ request }) => {
      posts.push(await request.json());
      return answer();
    }),
  );
};

/** The form with a Story Prompt, ready to begin. */
async function typed(text = 'Fish') {
  const user = userEvent.setup();
  show();
  await write(user, prompt(), text);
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
    const user = await typed('  Fish ');
    await user.dblClick(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalledTimes(1);
    });
    expect(posts).toHaveLength(1);
    const sent = startInputSchema.parse(posts[0]);
    // Exactly as typed, and nothing the participant did not choose.
    expect(posts[0]).toEqual({
      clientKey: sent.clientKey,
      mode: 'live',
      maximum: '1500000',
      prompt: '  Fish ',
    });
    // The record is the client key, the maximum and the selection, written before sending.
    expect(JSON.parse(String(storedAtPost))).toEqual(sent);
    expect(push).toHaveBeenCalledWith(`/stories/starts/${sent.clientKey}`);
    expect(stored()).toBeNull();
  });

  it('STW-11 Begin waits for a prompt that is neither blank nor over the bound', async () => {
    const user = await typed();
    await user.clear(prompt());
    await write(user, prompt(), '   ');
    expect(begin()).toBeDisabled();
    await user.clear(prompt());
    await write(user, prompt(), 'x'.repeat(PREMISE_LIMIT));
    expect(begin()).toBeEnabled();
    await write(user, prompt(), 'x');
    expect(begin()).toBeDisabled();
  });

  it('STW-17 a start that cannot be recorded is not sent, and the participant is told', async () => {
    onStart();
    const user = await typed();
    const spy = vi
      .spyOn(window.sessionStorage, 'setItem')
      .mockImplementation(() => {
        throw new Error('full');
      });
    try {
      await user.click(begin());
      expect(
        await screen.findByText(/cannot keep a record of the start/),
      ).toBeVisible();
    } finally {
      spy.mockRestore();
    }
    expect(posts).toHaveLength(0);
    expect(push).not.toHaveBeenCalled();
  });

  it('STW-34 shows no amount and sends the offered maximum with the start, with no cost step', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    expect(document.body).not.toHaveTextContent(/\$/);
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
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Something changed, so nothing was started.',
      );
    });
    expect(document.body).not.toHaveTextContent(/\$/);
    expect(push).not.toHaveBeenCalled();
    expect(stored()).toBeNull();
    await user.click(begin());
    await waitFor(() => {
      expect(push).toHaveBeenCalled();
    });
    expect(posts[1]).toMatchObject({ maximum: '2000000' });
  });

  it('STW-12 beginning has one way in, the Story Prompt, and offers no prepared experience or creative settings', async () => {
    const offered = {
      key: 'tides',
      version: 1,
      digest: 'abc',
      title: 'Tides',
      summary: 'A tide story',
      adjustments: ['invention.places'],
      locks: [],
      inventionPreset: 'custom',
      recommendedInvention: {
        characters: 'broad',
        places: 'broad',
        groups: 'broad',
        worldElements: 'broad',
        history: 'broad',
      },
      inventionMaximum: {
        characters: 'broad',
        places: 'broad',
        groups: 'broad',
        worldElements: 'broad',
        history: 'broad',
      },
    };
    server.use(
      http.get('*/api/starter/experiences', () =>
        HttpResponse.json({ items: [offered] }),
      ),
    );
    await typed();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();
    expect(screen.queryByText(/Tides/)).not.toBeInTheDocument();
    expect(screen.queryByText(/customi[sz]e/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/invention/i)).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Play' }),
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(prompt()).toBeVisible();
  });

  it('STW-12 STW-34 a chosen Storyteller is sent as its profile and revision number', async () => {
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return HttpResponse.json(playable);
      }),
    );
    const user = await typed();
    await user.click(await button('Choose a storyteller'));
    const dialog = await dialogNamed('Storytellers');
    await user.click(await dialog.findByRole('button', { name: 'Novelist' }));
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    await user.click(begin());
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    const sent = startInputSchema.parse(posts[0]);
    expect(sent).toMatchObject({
      prompt: 'Fish',
      profile: { id: id(1), revision: 1 },
    });
  });

  it('STW-41 STW-21 a refusal before admission removes the record, names its reason and keeps the text', async () => {
    server.use(
      http.post('*/api/stories', () => refusal(402, 'allowance_used_up')),
    );
    const user = await typed('My prompt');
    await user.click(begin());
    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'allowance is not enough',
      );
    });
    expect(stored()).toBeNull();
    expect(prompt()).toHaveValue('My prompt');
    expect(begin()).toBeEnabled();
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
    expect(screen.getByRole('link', { name: 'Check status' })).toHaveAttribute(
      'href',
      `/stories/starts/${startInputSchema.parse(posts[0]).clientKey}`,
    );
    expect(
      screen.getByText(/The server has no record of that start yet/),
    ).toBeVisible();
    expect(begin()).toBeDisabled();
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

  it('STW-18 keeps an unreadable record, sends nothing and says so', async () => {
    window.sessionStorage.setItem(RECORD_KEY, '{"nonsense":true}');
    const user = userEvent.setup();
    show();
    await write(user, prompt(), 'Fish');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'cannot read its record',
    );
    await user.click(begin());
    expect(posts).toHaveLength(0);
    expect(stored()).toBe('{"nonsense":true}');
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

  it('STW-51 a form shown for another session starts empty and sends nothing of the first one’s draft', async () => {
    onStart();
    const user = userEvent.setup();
    const first = show();
    await write(user, prompt(), 'Only A wrote this.');
    first.unmount();
    renderScoped(<NewStoryScreen ownerTag={'b'.repeat(32)} />);
    expect(prompt()).toHaveValue('');
    expect(begin()).toBeDisabled();
    expect(posts).toHaveLength(0);
  });

  it('STW-42 STW-45 a preset fills the Story Prompt, which stays editable; Escape changes nothing', async () => {
    const user = userEvent.setup();
    show();
    await user.click(await button('Pick a story preset'));
    await dialogNamed('Story presets');
    await user.keyboard('{Escape}');
    await closed();
    expect(prompt()).toHaveValue('');
    await user.click(await button('Pick a story preset'));
    const dialog = await dialogNamed('Story presets');
    await user.click(await dialog.findByRole('button', { name: 'Lighthouse' }));
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    expect(prompt()).toHaveValue('A keeper waits.');
    await write(user, prompt(), ' Squidward is a giant.');
    expect(prompt()).toHaveValue('A keeper waits. Squidward is a giant.');
    await user.click(await button('Pick a story preset'));
    const again = await dialogNamed('Story presets');
    expect(again.getByText(/replaces what you have written/)).toBeVisible();
  });

  it('STW-42 STW-43 STW-30 alerts in each dialog when its catalogue cannot be read', async () => {
    server.use(
      http.get('*/api/starter/templates', () => refusal(404, 'not_available')),
      http.get('*/api/storyteller/profiles', () =>
        refusal(404, 'not_available'),
      ),
    );
    const user = userEvent.setup();
    show();
    await user.click(await button('Pick a story preset'));
    const presets = await dialogNamed('Story presets');
    expect(await presets.findByRole('alert')).toHaveTextContent(
      /could not be read/,
    );
    await user.keyboard('{Escape}');
    await closed();
    await user.click(await button('Choose a storyteller'));
    const storytellers = await dialogNamed('Storytellers');
    expect(await storytellers.findByRole('alert')).toHaveTextContent(
      /could not be read/,
    );
  });

  it('STW-44 attached collections are sent with the start, without those removed', async () => {
    onStart();
    const user = await typed();
    await user.click(await button('Add collections'));
    const dialog = await dialogNamed('Library collections');
    await user.click(await dialog.findByRole('checkbox', { name: 'Lore 11' }));
    await user.click(dialog.getByRole('checkbox', { name: 'Lore 21' }));
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
    await user.click(await button('Remove Lore 11'));
    expect(
      screen.getByRole('button', { name: 'Add collections' }),
    ).toHaveFocus();
    await user.click(begin());
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    expect(posts[0]).toMatchObject({ references: [id(21)] });
  });

  it('STW-12 offers Inspect only where the server reports it, and sends it when ticked', async () => {
    server.use(
      http.get('*/api/dev/capabilities', () =>
        HttpResponse.json({ inspect: true }),
      ),
    );
    onStart();
    const user = await typed();
    await user.click(
      await screen.findByRole('checkbox', { name: 'Inspect (developer)' }),
    );
    await user.click(begin());
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    expect(posts[0]).toMatchObject({ inspect: true });
  });

  it('STW-12 offers no Inspect where the server does not report it', async () => {
    let asked = 0;
    server.use(
      http.get('*/api/dev/capabilities', () => {
        asked += 1;
        return HttpResponse.json({ inspect: false });
      }),
    );
    await typed();
    await waitFor(() => {
      expect(asked).toBe(1);
    });
    expect(
      screen.queryByRole('checkbox', { name: 'Inspect (developer)' }),
    ).not.toBeInTheDocument();
  });

  it('STW-12 an Inspect left unticked is not sent', async () => {
    server.use(
      http.get('*/api/dev/capabilities', () =>
        HttpResponse.json({ inspect: true }),
      ),
    );
    onStart();
    const user = await typed();
    expect(
      await screen.findByRole('checkbox', { name: 'Inspect (developer)' }),
    ).not.toBeChecked();
    await user.click(begin());
    await waitFor(() => {
      expect(posts).toHaveLength(1);
    });
    expect(posts[0]).not.toHaveProperty('inspect');
  });

  it.todo('STW-50 a collection can be looked into before it is attached');

  it.todo(
    'STW-35 an unfinished prompt is saved as a draft with an honest outcome',
  );
});

type Shown = Awaited<ReturnType<typeof dialogNamed>>;

describe('The storyteller of the start', () => {
  it('STW-43 keeps and sends a chosen profile that a later read no longer lists', async () => {
    let sent: unknown;
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        sent = await request.json();
        return refusal(422, 'profile_unavailable');
      }),
    );
    const user = userEvent.setup();
    const { client } = show();
    await user.click(await button('Choose a storyteller'));
    const dialog = await dialogNamed('Storytellers');
    await user.click(await dialog.findByRole('button', { name: 'Novelist' }));
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    server.use(
      http.get('*/api/storyteller/profiles', () =>
        HttpResponse.json({
          default: { profileId: id(2), revisionId: id(52) },
          items: [profile(2, 'Observer')],
        }),
      ),
    );
    await client.refetchQueries();
    expect(screen.getByText('Storyteller: Novelist')).toBeVisible();
    await write(user, prompt(), 'Fish');
    await user.click(await button('Begin'));
    await waitFor(() => {
      expect(sent).toMatchObject({ profile: { id: id(1), revision: 1 } });
    });
    expect(
      await screen.findByText(
        'That Storyteller is unavailable; choose another.',
      ),
    ).toBeVisible();
  });

  const box = (dialog: Shown) =>
    dialog.findByRole('textbox', { name: 'Storyteller prompt' });
  const select = (dialog: Shown) =>
    dialog.getByRole('button', { name: 'Select' });
  const view = (
    user: ReturnType<typeof userEvent.setup>,
    dialog: Shown,
    name: string,
  ) => user.click(dialog.getByRole('button', { name }));
  const reopen = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await button('Choose a storyteller'));
    return dialogNamed('Storytellers');
  };
  /** Every start the form sends, refused so that the form stays. */
  const sentStarts = () => {
    const sent: unknown[] = [];
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        sent.push(await request.json());
        return refusal(422, 'profile_unavailable');
      }),
    );
    return sent;
  };
  const beginWith = async (
    user: ReturnType<typeof userEvent.setup>,
    sent: unknown[],
  ) => {
    await write(user, prompt(), 'Fish');
    await user.click(await button('Begin'));
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    return sent[0];
  };

  /** The dialog of a freshly shown form. */
  const openStorytellers = async () => {
    const user = userEvent.setup();
    const { client } = show();
    await user.click(await button('Choose a storyteller'));
    const dialog = await dialogNamed('Storytellers');
    return { user, client, dialog };
  };

  it('STW-43 STW-46 STW-47 Select takes the edited instructions, the form says so, and the start sends them with that revision', async () => {
    const sent = sentStarts();
    const { user, dialog } = await openStorytellers();
    expect(await box(dialog)).toHaveValue('Observer instructions');
    await view(user, dialog, 'Novelist');
    expect(await box(dialog)).toHaveValue('Novelist instructions');
    await write(user, await box(dialog), ' AND SPEAKS LIKE A PIRATE');
    await user.click(select(dialog));
    await closed();
    expect(
      screen.getByText('Storyteller: Novelist, prompt edited'),
    ).toBeVisible();
    const again = await reopen(user);
    expect(await box(again)).toHaveValue(
      'Novelist instructions AND SPEAKS LIKE A PIRATE',
    );
    expect(select(again)).toBeDisabled();
    await write(user, await box(again), '!');
    expect(select(again)).toBeEnabled();
    await user.keyboard('{Escape}');
    await closed();
    expect(await beginWith(user, sent)).toMatchObject({
      profile: { id: id(1), revision: 1 },
      storytellerPrompt: 'Novelist instructions AND SPEAKS LIKE A PIRATE',
    });
  });

  it('STW-29 STW-43 STW-46 a storyteller is chosen, edited and the story begun by keyboard alone', async () => {
    const sent = sentStarts();
    const user = userEvent.setup();
    show();
    const tabTo = async (target: HTMLElement) => {
      for (
        let step = 0;
        step < 30 && document.activeElement !== target;
        step++
      ) {
        await user.tab();
      }
      expect(target).toHaveFocus();
    };
    await tabTo(prompt());
    await user.keyboard('Fish');
    await tabTo(await button('Choose a storyteller'));
    await user.keyboard('{Enter}');
    const dialog = await dialogNamed('Storytellers');
    await tabTo(await dialog.findByRole('button', { name: 'Novelist' }));
    await user.keyboard('{Enter}');
    await tabTo(await box(dialog));
    await user.keyboard('{Control>}{End}{/Control} AND RHYMES');
    await tabTo(select(dialog));
    await user.keyboard('{Enter}');
    await closed();
    await tabTo(begin());
    await user.keyboard('{Enter}');
    await waitFor(() => {
      expect(sent).toHaveLength(1);
    });
    expect(sent[0]).toMatchObject({
      prompt: 'Fish',
      profile: { id: id(1), revision: 1 },
      storytellerPrompt: 'Novelist instructions AND RHYMES',
    });
  });

  it('STW-47 sends no storyteller prompt while the text is the storyteller’s own', async () => {
    const sent = sentStarts();
    const { user, dialog } = await openStorytellers();
    await user.click(await dialog.findByRole('button', { name: 'Select' }));
    await closed();
    expect(screen.getByText('Storyteller: Observer')).toBeVisible();
    const body = await beginWith(user, sent);
    expect(body).toMatchObject({ profile: { id: id(2), revision: 1 } });
    expect(body).not.toHaveProperty('storytellerPrompt');
  });

  it('STW-43 STW-47 an edited text stays with the revision that filled it when the list moves on', async () => {
    const sent = sentStarts();
    const { user, client, dialog } = await openStorytellers();
    await write(user, await box(dialog), ' one');
    await user.click(select(dialog));
    await closed();
    server.use(
      http.get('*/api/storyteller/profiles', () =>
        HttpResponse.json({
          default: { profileId: id(2), revisionId: id(60) },
          items: [
            {
              ...profile(2, 'Observer'),
              headRevisionId: id(60),
              headRevision: 2,
              instructions: 'Newer instructions',
            },
          ],
        }),
      ),
    );
    await client.refetchQueries();
    const again = await reopen(user);
    expect(await box(again)).toHaveValue('Observer instructions one');
    await user.click(again.getByRole('button', { name: 'Close' }));
    await closed();
    expect(await beginWith(user, sent)).toMatchObject({
      profile: { id: id(2), revision: 1 },
      storytellerPrompt: 'Observer instructions one',
    });
  });
});

const scriptedBox = () =>
  screen.queryByRole('checkbox', { name: 'Scripted run (developer)' });

/** The start offer of each mode: a maximum, or the refusal of a mode that is not offered. */
function offers(live: string | null, scripted: string | null) {
  const asked: string[] = [];
  server.use(
    http.get('*/api/stories/start-offer', ({ request }) => {
      const mode = new URL(request.url).searchParams.get('mode') ?? '';
      asked.push(mode);
      const maximum = mode === 'scripted' ? scripted : live;
      return maximum === null
        ? refusal(422, 'mode_unavailable')
        : HttpResponse.json({ maximum });
    }),
    http.post('*/api/stories', async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json(playable);
    }),
  );
  return asked;
}

async function sentOnBegin(user: ReturnType<typeof userEvent.setup>) {
  await waitFor(() => {
    expect(begin()).toBeEnabled();
  });
  await user.click(begin());
  await waitFor(() => {
    expect(posts.length).toBeGreaterThan(0);
  });
  return posts.at(-1);
}

async function filled() {
  const user = userEvent.setup();
  show();
  await write(user, prompt(), 'Fish');
  return user;
}

describe('The developer\u2019s scripted run', () => {
  it('STW-48 offers an unticked checkbox where the scripted mode is offered, and starts live until it is ticked', async () => {
    offers('1500000', '700000');
    const user = await filled();
    const box = await screen.findByRole('checkbox', {
      name: 'Scripted run (developer)',
    });
    expect(box).not.toBeChecked();
    expect(screen.queryByText(/scripted model/)).not.toBeInTheDocument();
    expect(await sentOnBegin(user)).toMatchObject({
      mode: 'live',
      maximum: '1500000',
    });
  });

  it('STW-48 a ticked box starts scripted with the scripted maximum, says so, and unticked goes back', async () => {
    offers('1500000', '700000');
    const user = await filled();
    const box = await screen.findByRole('checkbox', {
      name: 'Scripted run (developer)',
    });
    await user.click(box);
    expect(screen.getByText(/scripted model/)).toBeVisible();
    await user.click(box);
    expect(screen.queryByText(/scripted model/)).not.toBeInTheDocument();
    await user.click(box);
    expect(await sentOnBegin(user)).toMatchObject({
      mode: 'scripted',
      maximum: '700000',
    });
  });

  it('STW-48 there is no checkbox where the scripted mode is not offered, and the address chooses nothing', async () => {
    window.history.replaceState(null, '', '/stories/new?scripted=true');
    const asked = offers('1500000', null);
    const user = await filled();
    await waitFor(() => {
      expect(asked).toContain('scripted');
    });
    expect(scriptedBox()).toBeNull();
    expect(await sentOnBegin(user)).toMatchObject({ mode: 'live' });
    window.history.replaceState(null, '', '/');
  });

  it('STW-48 where only the scripted mode is offered, Begin waits for the box', async () => {
    offers(null, '700000');
    const user = await filled();
    const box = await screen.findByRole('checkbox', {
      name: 'Scripted run (developer)',
    });
    expect(begin()).toBeDisabled();
    await user.click(box);
    expect(await sentOnBegin(user)).toMatchObject({
      mode: 'scripted',
      maximum: '700000',
    });
  });

  it('STW-48 a maximum the server reported for live is never sent with a scripted start', async () => {
    offers('1500000', '700000');
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        return posts.length === 1
          ? refusal(409, 'maximum_changed', { maximum: '2000000' })
          : HttpResponse.json(playable);
      }),
    );
    const user = await filled();
    const box = await screen.findByRole('checkbox', {
      name: 'Scripted run (developer)',
    });
    await sentOnBegin(user);
    expect(await screen.findByText(/something changed/i)).toBeVisible();
    await user.click(box);
    await user.click(begin());
    await waitFor(() => {
      expect(posts).toHaveLength(2);
    });
    expect(posts[1]).toMatchObject({ mode: 'scripted', maximum: '700000' });
  });

  const boxRole = { name: 'Scripted run (developer)' };
  const tick = async (user: ReturnType<typeof userEvent.setup>) => {
    await user.click(await screen.findByRole('checkbox', boxRole));
  };

  it('STW-48 a scripted offer that fails otherwise offers no checkbox and leaves the live start', async () => {
    let asked = 0;
    offers('1500000', '700000');
    server.use(
      http.get('*/api/stories/start-offer', ({ request }) => {
        if (new URL(request.url).searchParams.get('mode') === 'live') {
          return HttpResponse.json({ maximum: '1500000' });
        }
        asked += 1;
        return refusal(500, 'internal_error');
      }),
    );
    const user = await filled();
    await waitFor(() => {
      expect(asked).toBeGreaterThan(0);
    });
    expect(await sentOnBegin(user)).toMatchObject({ mode: 'live' });
    expect(scriptedBox()).toBeNull();
  });

  it('STW-48 a refusal is shown only while the mode it refused is chosen', async () => {
    offers('1500000', '700000');
    server.use(
      http.post('*/api/stories', () => refusal(409, 'maximum_changed')),
    );
    const user = await filled();
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    await user.click(begin());
    expect(await screen.findByText(/something changed/i)).toBeVisible();
    await tick(user);
    expect(screen.queryByText(/something changed/i)).not.toBeInTheDocument();
    await tick(user);
    expect(screen.getByText(/something changed/i)).toBeVisible();
  });

  it('STW-48 toggling while a start is being sent sends nothing else and keeps its refusal with its mode', async () => {
    let release = () => {
      void 0;
    };
    const held = new Promise<void>((resolve) => (release = resolve));
    offers('1500000', '700000');
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        posts.push(await request.json());
        await held;
        return refusal(409, 'maximum_changed', { maximum: '2000000' });
      }),
    );
    const user = await filled();
    await tick(user);
    await waitFor(() => {
      expect(begin()).toBeEnabled();
    });
    await user.click(begin());
    expect(await screen.findByText('Starting your story.')).toHaveAttribute(
      'role',
      'status',
    );
    await tick(user);
    release();
    await waitFor(() => {
      expect(stored()).toBeNull();
      expect(begin()).toBeEnabled();
    });
    expect(posts).toHaveLength(1);
    expect(posts[0]).toMatchObject({ mode: 'scripted' });
    expect(screen.queryByText(/something changed/i)).not.toBeInTheDocument();
  });

  it.each([
    { recorded: 'scripted', ticked: false, next: 'live', maximum: '1500000' },
    { recorded: 'live', ticked: true, next: 'scripted', maximum: '700000' },
  ])(
    'STW-48 a $recorded record sent again leaves the box, shows its refusal and lends no maximum to a $next start',
    async ({ recorded, ticked, next, maximum }) => {
      const record = {
        clientKey: id(9),
        mode: recorded,
        maximum: '600000',
        prompt: 'Fish',
      };
      window.sessionStorage.setItem(RECORD_KEY, JSON.stringify(record));
      offers('1500000', '700000');
      server.use(
        http.post('*/api/stories', async ({ request }) => {
          posts.push(await request.json());
          return posts.length === 1
            ? refusal(409, 'maximum_changed', { maximum: '2000000' })
            : HttpResponse.json(playable);
        }),
      );
      const user = await filled();
      const box = await screen.findByRole('checkbox', boxRole);
      if (ticked) {
        await user.click(box);
      }
      await user.click(
        screen.getByRole('button', { name: 'Send the same start again' }),
      );
      expect(await screen.findByText(/something changed/i)).toBeVisible();
      expect(posts).toEqual([record]);
      if (ticked) {
        expect(box).toBeChecked();
      } else {
        expect(box).not.toBeChecked();
      }
      await waitFor(() => {
        expect(begin()).toBeEnabled();
      });
      await user.click(begin());
      await waitFor(() => {
        expect(posts).toHaveLength(2);
      });
      expect(posts[1]).toMatchObject({ mode: next, maximum });
    },
  );
});
