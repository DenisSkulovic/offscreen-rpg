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
  presentation: {},
  creativeDefaults: null,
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
async function open(name: string) {
  const user = userEvent.setup();
  renderScoped(
    <NewStoryScreen ownerTag={OWNER_TAG} requestedExecutionMode="live" />,
  );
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
    await user.type(prompt(), ' Squidward is a giant.');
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
    await user.type(prompt(), 'My own');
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
    await user.type(prompt(), 'My own');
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
    const { client } = renderScoped(
      <NewStoryScreen ownerTag={OWNER_TAG} requestedExecutionMode="live" />,
    );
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
    await user.type(prompt(), 'Fish');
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

describe('Library collections', () => {
  it('STW-44 attaches up to the bound and detaches in the dialog or on the form', async () => {
    const { user, dialog } = await open('Add collections');
    const box = (n: number) =>
      dialog.getByRole('checkbox', { name: `Lore ${String(n)}` });
    await dialog.findByRole('checkbox', { name: 'Lore 11' });
    for (const n of [11, 12, 13, 14].slice(0, STORY_LIMITS.maxReferences)) {
      await user.click(box(n));
    }
    expect(box(15)).toHaveAttribute('aria-disabled', 'true');
    await user.click(box(12));
    await user.click(dialog.getByRole('button', { name: 'Done' }));
    await closed();
    const attached = within(
      screen.getByRole('list', { name: 'Attached collections' }),
    );
    expect(attached.getAllByRole('listitem')).toHaveLength(
      STORY_LIMITS.maxReferences - 1,
    );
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
