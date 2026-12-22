import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { STORY_LIMITS } from '@offscreen/stories/schemas';
import { NewStoryScreen } from '../src';
import { id, OWNER_TAG, refusal, startMockServer } from './msw';
import { renderScoped } from './render';

vi.mock('next/navigation', () => ({ useRouter: () => ({ push: vi.fn() }) }));

const server = startMockServer();
const template = (key: string, title: string, text?: string) => ({
  key,
  version: 1,
  digest: 'abc',
  title,
  summary: `About ${title}`,
  ...(text === undefined ? {} : { text }),
});
const profile = (n: number, name: string) => ({
  profileId: id(n),
  headRevisionId: id(n + 50),
  headRevision: 1,
  kind: 'builtin',
  builtinKey: null,
  name,
  description: `How ${name} writes`,
  instructions: `${name} instructions`,
  presentation: {},
});
const profiles = (fallback: number | null) =>
  http.get('*/api/storyteller/profiles', () =>
    HttpResponse.json({
      default: fallback && {
        profileId: id(fallback),
        revisionId: id(fallback + 50),
      },
      items: [profile(1, 'Novelist'), profile(2, 'Observer')],
    }),
  );
const collection = (n: number) => ({
  collectionId: id(n),
  edition: 1,
  title: `Lore ${String(n)}`,
});

beforeEach(() => {
  window.sessionStorage.clear();
  server.use(
    http.get('*/api/stories/start-offer', () =>
      HttpResponse.json({ maximum: '1500000' }),
    ),
    profiles(2),
    http.get('*/api/dev/capabilities', () => refusal(404, 'not_found')),
    http.get('*/api/starter/templates', () =>
      HttpResponse.json({
        items: [
          template('fish', 'Fish', 'The fish strike.'),
          template('light', 'Lighthouse', 'A keeper waits.'),
          template('empty', 'Empty'),
        ],
      }),
    ),
    http.get('*/api/collections', ({ request }) =>
      HttpResponse.json({
        items:
          new URL(request.url).searchParams.get('scope') === 'shared'
            ? [collection(21)]
            : [11, 12, 13, 14, 15].map(collection),
      }),
    ),
  );
});

const prompt = () => screen.getByLabelText(/what is your story about/i);
const button = (name: string) => screen.findByRole('button', { name });
/** Pasted, because typing renders the whole form once for each character. */
async function write(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  text: string,
) {
  await user.click(field);
  await user.paste(text);
}
async function open(name: string) {
  const user = userEvent.setup();
  renderScoped(<NewStoryScreen ownerTag={OWNER_TAG} />);
  await user.click(await button(name));
  return { user, dialog: within(await screen.findByRole('dialog')) };
}
const closed = () =>
  waitFor(() => {
    expect(screen.queryByRole('dialog')).toBeNull();
  });

describe('Story presets', () => {
  it('STW-42 views the first preset, and Select fills the field with the viewed one, still editable', async () => {
    const { user, dialog } = await open('Pick a story preset');
    expect(await dialog.findByText('The fish strike.')).toBeVisible();
    expect(dialog.getByText('About Fish')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Lighthouse' }));
    expect(dialog.getByText('A keeper waits.')).toBeVisible();
    expect(dialog.queryByText('The fish strike.')).toBeNull();
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    expect(prompt()).toHaveValue('A keeper waits.');
    await write(user, prompt(), ' Squidward is a giant.');
    expect(prompt()).toHaveValue('A keeper waits. Squidward is a giant.');
  });

  it('STW-42 Select is disabled for a preset without text and for the one the field already holds', async () => {
    const { user, dialog } = await open('Pick a story preset');
    await user.click(await dialog.findByRole('button', { name: 'Empty' }));
    expect(dialog.getByRole('button', { name: 'Select' })).toBeDisabled();
    await user.click(dialog.getByRole('button', { name: 'Lighthouse' }));
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    await user.click(await button('Pick a story preset'));
    const again = within(await screen.findByRole('dialog'));
    expect(again.getByText('A keeper waits.')).toBeVisible();
    expect(again.getByRole('button', { name: 'Select' })).toBeDisabled();
    expect(again.queryByText(/replaces/)).toBeNull();
  });

  it('STW-42 STW-45 says when Select would replace own words; Escape and Close change nothing', async () => {
    const { user, dialog } = await open('Pick a story preset');
    expect(dialog.queryByText(/replaces/)).toBeNull();
    await user.keyboard('{Escape}');
    await closed();
    expect(prompt()).toHaveValue('');
    await write(user, prompt(), 'My own');
    await user.click(await button('Pick a story preset'));
    const again = within(await screen.findByRole('dialog'));
    expect(again.getByText(/replaces what you have written/)).toBeVisible();
    await user.click(again.getByRole('button', { name: 'Lighthouse' }));
    await user.click(again.getByRole('button', { name: 'Close' }));
    await closed();
    expect(prompt()).toHaveValue('My own');
  });

  it('STW-42 a preset whose text the field already holds is disabled, whichever preset filled it', async () => {
    server.use(
      http.get('*/api/starter/templates', () =>
        HttpResponse.json({
          items: [template('a', 'One', 'Same.'), template('b', 'Two', 'Same.')],
        }),
      ),
    );
    const { user, dialog } = await open('Pick a story preset');
    await user.click(await dialog.findByRole('button', { name: 'Select' }));
    await closed();
    await user.click(await button('Pick a story preset'));
    const again = within(await screen.findByRole('dialog'));
    await user.click(again.getByRole('button', { name: 'Two' }));
    expect(again.getByRole('button', { name: 'Select' })).toBeDisabled();
  });

  it('STW-42 describes Select with the warning, and gives none for a preset that cannot be selected', async () => {
    const { user, dialog } = await open('Pick a story preset');
    await user.click(await dialog.findByRole('button', { name: 'Close' }));
    await closed();
    await write(user, prompt(), 'My own');
    await user.click(await button('Pick a story preset'));
    const again = within(await screen.findByRole('dialog'));
    expect(
      again.getByRole('button', { name: 'Select' }),
    ).toHaveAccessibleDescription(/replaces what you have written/);
    await user.click(again.getByRole('button', { name: 'Empty' }));
    expect(again.queryByText(/replaces/)).toBeNull();
  });

  it('STW-42 STW-30 says politely that presets are loading, and that there are none', async () => {
    server.use(
      http.get('*/api/starter/templates', async () => {
        await delay(150);
        return HttpResponse.json({ items: [] });
      }),
    );
    const { dialog } = await open('Pick a story preset');
    expect(dialog.getByRole('status')).toHaveTextContent('Loading');
    await waitFor(() => {
      expect(dialog.getByRole('status')).toHaveTextContent(/no story presets/);
    });
  });

  it('STW-42 STW-30 alerts when the presets cannot be read', async () => {
    server.use(
      http.get('*/api/starter/templates', () => refusal(404, 'not_available')),
    );
    const { dialog } = await open('Pick a story preset');
    expect(await dialog.findByRole('alert')).toHaveTextContent(
      /could not be read/,
    );
    expect(dialog.queryByRole('button', { name: 'Select' })).toBeNull();
  });
});

describe('The Storyteller', () => {
  it('STW-43 names the default, views it first, and Select chooses another', async () => {
    const { user, dialog } = await open('Choose a storyteller');
    expect(await dialog.findByText('How Observer writes')).toBeVisible();
    expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Novelist' }));
    expect(dialog.getByText('How Novelist writes')).toBeVisible();
    await user.click(dialog.getByRole('button', { name: 'Select' }));
    await closed();
    expect(screen.getByText('Storyteller: Novelist')).toBeVisible();
    await user.click(await button('Choose a storyteller'));
    const again = within(await screen.findByRole('dialog'));
    expect(again.getByText('How Novelist writes')).toBeVisible();
    expect(again.getByRole('button', { name: 'Select' })).toBeDisabled();
  });

  it('STW-43 keeps and sends a chosen profile that a later read no longer lists', async () => {
    let sent: unknown;
    server.use(
      http.post('*/api/stories', async ({ request }) => {
        sent = await request.json();
        return refusal(422, 'profile_unavailable');
      }),
    );
    const user = userEvent.setup();
    const { client } = renderScoped(<NewStoryScreen ownerTag={OWNER_TAG} />);
    await user.click(await button('Choose a storyteller'));
    const dialog = within(await screen.findByRole('dialog'));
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

  it('STW-45 viewing another Storyteller and closing changes nothing', async () => {
    const { user, dialog } = await open('Choose a storyteller');
    await user.click(await dialog.findByRole('button', { name: 'Novelist' }));
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
  });

  it('STW-43 with no default it says one must be chosen', async () => {
    server.use(profiles(null));
    const { dialog } = await open('Choose a storyteller');
    expect(await dialog.findByText('How Novelist writes')).toBeVisible();
    expect(
      screen.getByText(/default storyteller is unavailable; choose one/),
    ).toBeInTheDocument();
  });
});

type Shown = Awaited<ReturnType<typeof open>>['dialog'];

describe('The storyteller prompt', () => {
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
    return within(await screen.findByRole('dialog'));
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
  const begin = async (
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

  it('STW-43 STW-46 STW-47 Select takes the edited instructions, the form says so, and the start sends them with that revision', async () => {
    const sent = sentStarts();
    const { user, dialog } = await open('Choose a storyteller');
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
    expect(await begin(user, sent)).toMatchObject({
      profile: { id: id(1), revision: 1 },
      storytellerPrompt: 'Novelist instructions AND SPEAKS LIKE A PIRATE',
    });
  });

  it('STW-47 sends no storyteller prompt while the text is the storyteller’s own', async () => {
    const sent = sentStarts();
    const { user, dialog } = await open('Choose a storyteller');
    await user.click(select(dialog));
    await closed();
    expect(screen.getByText('Storyteller: Observer')).toBeVisible();
    const body = await begin(user, sent);
    expect(body).toMatchObject({ profile: { id: id(2), revision: 1 } });
    expect(body).not.toHaveProperty('storytellerPrompt');
  });

  it('STW-46 states the size against the bound, refuses a blank or too long text, and restores the own text', async () => {
    const { user, dialog } = await open('Choose a storyteller');
    const field = await box(dialog);
    expect(field).toHaveAccessibleDescription(/^21 \/ 8192$/);
    expect(dialog.queryByRole('button', { name: /restore/i })).toBeNull();
    await user.clear(field);
    expect(select(dialog)).toBeDisabled();
    expect(field).toHaveAccessibleDescription(/blank/);
    await user.click(field);
    await user.paste('\u20ac'.repeat(2731));
    expect(select(dialog)).toBeDisabled();
    expect(field).toHaveAccessibleDescription(/8193 \/ 8192 - too long/);
    await user.click(dialog.getByRole('button', { name: /restore/i }));
    expect(field).toHaveValue('Observer instructions');
    expect(select(dialog)).toBeEnabled();
  });

  it('STW-46 STW-45 keeps each storyteller’s edits while the dialog is open, and drops them on closing', async () => {
    const { user, dialog } = await open('Choose a storyteller');
    await write(user, await box(dialog), ' one');
    await view(user, dialog, 'Novelist');
    await write(user, await box(dialog), ' two');
    await view(user, dialog, 'Observer');
    expect(await box(dialog)).toHaveValue('Observer instructions one');
    await user.keyboard('{Escape}');
    await closed();
    expect(screen.getByText('Storyteller: Observer (default)')).toBeVisible();
    const again = await reopen(user);
    expect(await box(again)).toHaveValue('Observer instructions');
  });

  it('STW-46 says when Select would replace an edited text with another storyteller’s', async () => {
    const { user, dialog } = await open('Choose a storyteller');
    await write(user, await box(dialog), ' one');
    await user.click(select(dialog));
    await closed();
    const again = await reopen(user);
    expect(again.queryByText(/replaces/)).toBeNull();
    await view(user, again, 'Novelist');
    expect(select(again)).toHaveAccessibleDescription(
      /replaces your edited prompt for Observer/,
    );
  });

  it('STW-43 STW-47 an edited text stays with the revision that filled it when the list moves on', async () => {
    const sent = sentStarts();
    const user = userEvent.setup();
    const { client } = renderScoped(<NewStoryScreen ownerTag={OWNER_TAG} />);
    await user.click(await button('Choose a storyteller'));
    const dialog = within(await screen.findByRole('dialog'));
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
    expect(await begin(user, sent)).toMatchObject({
      profile: { id: id(2), revision: 1 },
      storytellerPrompt: 'Observer instructions one',
    });
  });

  /** The catalogue stops listing Novelist. */
  const dropNovelist = () => {
    server.use(
      http.get('*/api/storyteller/profiles', () =>
        HttpResponse.json({
          default: { profileId: id(2), revisionId: id(52) },
          items: [profile(2, 'Observer')],
        }),
      ),
    );
  };
  const rendered = async () => {
    const user = userEvent.setup();
    const { client } = renderScoped(<NewStoryScreen ownerTag={OWNER_TAG} />);
    await user.click(await button('Choose a storyteller'));
    const dialog = within(await screen.findByRole('dialog'));
    await view(user, dialog, 'Novelist');
    await write(user, await box(dialog), ' two');
    return { user, client, dialog };
  };

  it('STW-46 an edited choice that leaves the list stays listed and viewed', async () => {
    const { user, client, dialog } = await rendered();
    await user.click(select(dialog));
    await closed();
    dropNovelist();
    await client.refetchQueries();
    const again = await reopen(user);
    expect(again.getByRole('button', { name: 'Novelist' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(await box(again)).toHaveValue('Novelist instructions two');
    expect(select(again)).toBeDisabled();
  });

  it('STW-46 an edited storyteller dropped by a refetch while its dialog is open stays viewed, and Select takes it', async () => {
    const { user, client, dialog } = await rendered();
    dropNovelist();
    await client.refetchQueries();
    expect(await box(dialog)).toHaveValue('Novelist instructions two');
    await user.click(select(dialog));
    await closed();
    expect(
      screen.getByText('Storyteller: Novelist, prompt edited'),
    ).toBeVisible();
  });
});

describe('Library collections', () => {
  /** The dialog, and the checkbox of each own collection by its number, read once. */
  const ownCollections = async () => {
    const { user, dialog } = await open('Add collections');
    const boxes = await dialog.findAllByRole('checkbox', { name: /^Lore 1/ });
    const box = (n: number) => {
      const found = boxes[n - 11];
      if (!found) {
        throw new Error(`no collection ${String(n)}`);
      }
      return found;
    };
    return { user, dialog, box };
  };

  it('STW-44 attaches up to the bound', async () => {
    const { user, box } = await ownCollections();
    const upToBound = [11, 12, 13, 14].slice(0, STORY_LIMITS.maxReferences);
    for (const n of upToBound) {
      await user.click(box(n));
    }
    for (const n of upToBound) {
      expect(box(n)).toBeChecked();
    }
    expect(box(15)).toHaveAccessibleName('Lore 15');
    expect(box(15)).toHaveAttribute('aria-disabled', 'true');
  });

  it('STW-44 detaches in the dialog or on the form', async () => {
    const { user, dialog, box } = await ownCollections();
    for (const n of [11, 12, 13]) {
      await user.click(box(n));
    }
    await user.click(box(12));
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
    const attached = within(
      screen.getByRole('list', { name: 'Attached collections' }),
    );
    expect(attached.getAllByRole('listitem')).toHaveLength(2);
    await user.click(attached.getByRole('button', { name: 'Remove Lore 11' }));
    expect(attached.queryByText('Lore 11')).toBeNull();
    expect(await button('Add collections')).toHaveFocus();
    expect(attached.getByText('Lore 13')).toBeVisible();
  });

  it('STW-44 attaches a collection shared with the participant', async () => {
    const { user, dialog } = await open('Add collections');
    const shared = within(
      dialog.getByRole('group', { name: 'Shared with you' }),
    );
    await user.click(await shared.findByRole('checkbox', { name: 'Lore 21' }));
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
    expect(screen.getByText('Lore 21')).toBeVisible();
  });
});
