import { OwnerScope } from '@offscreen/authn-web';
import { type DehydratedState, HydrationBoundary } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ARCHIVE,
  entry,
  gate,
  GONE,
  KEPT,
  OWNER_TAG,
  recordRequests,
  refusal,
  serveArchive,
  serveSetup,
  STORY,
  V1,
  V2,
} from '../../test/fixtures/archive';
import {
  addressQuery,
  renderWithClient,
  returnToWindow,
  visit,
  WithRouter,
} from '../../test/fixtures/render';
import { server } from '../../test/server';
import { loadArchive } from '../server/archive-loader';
import { ArchiveScreen } from './archive-screen';

vi.mock('server-only', () => ({}));

/** The screen as the page mounts it, with what the server read if it read anything. */
function show(state?: DehydratedState) {
  const view = renderWithClient(
    <HydrationBoundary state={state}>
      <ArchiveScreen storyId={STORY} ownerTag={OWNER_TAG} />
    </HydrationBoundary>,
  );
  return { user: userEvent.setup(), ...view };
}

beforeEach(() => {
  visit('');
  serveArchive();
});

describe('archive screen', () => {
  it('LW-3 LW-7 shows the documents as of the passage in the address, including one deleted since', async () => {
    visit('?passage=1');
    show();
    expect(await screen.findByText('deleted.txt')).toBeVisible();
    expect(screen.getByRole('combobox', { name: 'Passage' })).toHaveTextContent(
      'Passage 1',
    );
    expect(
      screen.getByRole('heading', { level: 1, name: 'Archive' }),
    ).toBeVisible();
  });

  it('LW-3 choosing an earlier passage shows its documents', async () => {
    visit('?passage=2');
    const { user } = show();
    await screen.findByText('a.txt');
    await user.click(screen.getByRole('combobox', { name: 'Passage' }));
    await user.click(await screen.findByRole('option', { name: 'Passage 1' }));
    expect(await screen.findByText('deleted.txt')).toBeVisible();
    expect(addressQuery().get('passage')).toBe('1');
  });

  it('LW-9 links back to the story', () => {
    show();
    expect(
      within(screen.getByRole('navigation', { name: 'Story' })).getByRole(
        'link',
        { name: 'Back to the story' },
      ),
    ).toHaveAttribute('href', `/stories/${STORY}`);
  });

  it('LW-2 opened without a passage shows the documents of the latest', async () => {
    show();
    expect(await screen.findByText('a.txt')).toBeVisible();
    expect(screen.queryByText('deleted.txt')).not.toBeInTheDocument();
  });

  it('LW-8 a selection adds a history entry', async () => {
    visit('?passage=2');
    const { user } = show();
    const entries = window.history.length;
    await user.click(await screen.findByRole('link', { name: 'a.txt' }));
    expect(addressQuery().get('document')).toBe(KEPT);
    expect(addressQuery().get('version')).toBe(V2);
    expect(window.history.length).toBe(entries + 1);
    expect(await screen.findByText(`body of ${KEPT} at ${V2}`)).toBeVisible();
  });

  it('LW-4 LW-8 LW-28 opens an earlier version from the history, whose link keeps the focus', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    const { user } = show();
    const earlier = await screen.findByRole('link', {
      name: 'Version from passage 1',
    });
    await user.click(earlier);
    expect(earlier).toHaveFocus();
    expect(await screen.findByText(`body of ${KEPT} at ${V1}`)).toBeVisible();
    expect(earlier).toHaveFocus();
  });

  it('LW-7 LW-8 an address that returns to an earlier selection shows it again', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    show();
    await screen.findByText(`body of ${KEPT} at ${V2}`);
    act(() => {
      visit('?passage=2');
    });
    expect(
      screen.queryByText(`body of ${KEPT} at ${V2}`),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Version history' }),
    ).not.toBeInTheDocument();
  });

  it('LW-15 a late answer for an earlier selection does not replace the current one', async () => {
    const late = gate();
    let answered = false;
    server.use(
      http.get('*/passages/:number/library/:document', async ({ request }) => {
        const versionId = new URL(request.url).searchParams.get('versionId');
        if (versionId === V1) {
          await late.opened;
          answered = true;
        }
        return HttpResponse.json({
          documentId: KEPT,
          path: 'notes/a.txt',
          versionId,
          text: `text of ${String(versionId)}`,
          content: 'present',
        });
      }),
    );
    visit(`?passage=2&document=${KEPT}&version=${V1}`);
    const { user } = show();
    await user.click(
      await screen.findByRole('link', { name: 'Version from passage 2' }),
    );
    await screen.findByText(`text of ${V2}`);
    late.open();
    await waitFor(() => {
      expect(answered).toBe(true);
    });
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)));
    expect(screen.getByText(`text of ${V2}`)).toBeVisible();
    expect(screen.queryByText(`text of ${V1}`)).not.toBeInTheDocument();
  });

  it('LW-19 sends only reads', async () => {
    visit('?passage=2');
    const methods: string[] = [];
    server.events.on('request:start', ({ request }) => {
      methods.push(request.method);
    });
    const { user } = show();
    await user.click(await screen.findByRole('link', { name: 'a.txt' }));
    await screen.findByText(`body of ${KEPT} at ${V2}`);
    expect(methods.length).toBeGreaterThanOrEqual(4);
    expect(methods.every((m) => m === 'GET')).toBe(true);
  });

  it('LW-12 a failed documents read is an alert with a retry, and the passages stay usable', async () => {
    visit('?passage=2');
    let fail = true;
    server.use(
      http.get('*/passages/:number/library', () => {
        return fail
          ? refusal(503, 'unavailable')
          : HttpResponse.json({ items: [entry(KEPT, 'notes/a.txt')] });
      }),
    );
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The documents could not be loaded.');
    expect(screen.getByRole('combobox', { name: 'Passage' })).toBeVisible();
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('a.txt')).toBeVisible();
  });

  it('LW-11 LW-12 the same version as of another passage starts at loading, not at the failure before', async () => {
    const at = (passage: number) =>
      `?passage=${String(passage)}&document=${KEPT}&version=${V2}`;
    visit(at(3));
    server.use(
      http.get('*/passages/3/library/:document', () =>
        refusal(409, 'writing_unavailable'),
      ),
      http.get('*/passages/3/library/:document/history', () =>
        refusal(409, 'writing_unavailable'),
      ),
      http.get('*/passages/2/library/:document', () => delay('infinite')),
      http.get('*/passages/2/library/:document/history', () =>
        delay('infinite'),
      ),
    );
    show();
    await screen.findByText('The document could not be loaded.');
    await screen.findByText('The version history could not be loaded.');
    act(() => {
      visit(at(2));
    });
    expect(await screen.findByText('Loading the document')).toBeVisible();
    expect(screen.getByText('Loading the version history')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('LW-14 a 404 is not available, with the latest passage offered', async () => {
    visit('?passage=9');
    server.use(
      http.get('*/passages/:number/library', () => refusal(404, 'not_found')),
    );
    show();
    expect(await screen.findByText(/not available/i)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Go to the latest passage' }),
    ).toHaveAttribute('href', ARCHIVE);
  });

  it('LW-29 a further page that is not found leaves the archive as it was', async () => {
    visit('?passage=2');
    server.use(
      http.get('*/passages/:number/library', ({ request }) =>
        new URL(request.url).searchParams.has('cursor')
          ? refusal(404, 'not_found')
          : HttpResponse.json({
              items: [entry(KEPT, 'notes/a.txt')],
              next: 'notes/a.txt',
            }),
      ),
    );
    const { user } = show();
    await user.click(
      await screen.findByRole('button', { name: 'More documents' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'More documents could not be loaded.',
    );
    expect(screen.getByText('a.txt')).toBeVisible();
  });

  it('LW-14 an address naming a document without a passage is not available', () => {
    visit(`?document=${KEPT}&version=${V2}`);
    show();
    expect(screen.getByText(/not available/i)).toBeVisible();
    expect(screen.getAllByRole('heading', { level: 1 })).toHaveLength(1);
    expect(screen.getAllByRole('main')).toHaveLength(1);
  });

  it('LW-10 the first view is read on the server and rendered with the page', async () => {
    const first = await loadArchive({
      apiOrigin: 'http://api.test',
      cookie: 'c=1',
      ownerTag: OWNER_TAG,
      storyId: STORY,
      searchParams: { passage: '2' },
    });
    if (first.kind !== 'render') {
      throw new Error('expected a render');
    }
    visit('?passage=2');
    const sent = recordRequests();
    const { user } = show(first.state);
    expect(screen.getByText('a.txt')).toBeVisible();
    await user.click(screen.getByRole('combobox', { name: 'Passage' }));
    expect(
      await screen.findByRole('option', { name: 'Passage 1' }),
    ).toBeVisible();
    expect(sent).toEqual([]);
  });

  it('LW-39 a document that opens takes the focus to its heading, and not on arrival', async () => {
    visit(`?passage=1&document=${KEPT}&version=${V2}`);
    const { user } = show();
    await screen.findByText(`body of ${KEPT} at ${V2}`);
    expect(document.body).toHaveFocus();
    await user.click(screen.getByRole('link', { name: 'deleted.txt' }));
    await screen.findByText(`body of ${GONE} at ${V1}`);
    // The fixture answers every document under one path.
    const heading = screen.getByRole('heading', { name: 'notes/a.txt' });
    await waitFor(() => {
      expect(heading).toHaveFocus();
    });
  });

  it('LW-38 LW-39 the way back leads to the list, at the link of the document that was open', async () => {
    visit('?passage=1');
    const { user } = show();
    await user.click(await screen.findByRole('link', { name: 'deleted.txt' }));
    await user.click(
      screen.getByRole('link', { name: 'Back to the documents' }),
    );
    expect(addressQuery().get('document')).toBeNull();
    expect(screen.getByRole('link', { name: 'deleted.txt' })).toHaveFocus();
  });

  it('LW-39 the way back without a link for the document leads to the heading of the documents', async () => {
    visit(`?passage=2&document=${GONE}&version=${V1}`);
    const { user } = show();
    await screen.findByText('a.txt');
    await user.click(
      screen.getByRole('link', { name: 'Back to the documents' }),
    );
    expect(screen.getByRole('heading', { name: 'Documents' })).toHaveFocus();
  });

  it('LW-40 a document that arrives after the reader moved on leaves the focus there', async () => {
    visit('?passage=2');
    const late = gate();
    server.use(
      http.get('*/passages/:number/library/:document', async () => {
        await late.opened;
        return HttpResponse.json({
          documentId: KEPT,
          path: 'notes/a.txt',
          versionId: V2,
          text: 'late text',
          content: 'present',
        });
      }),
    );
    const { user } = show();
    await user.click(await screen.findByRole('link', { name: 'a.txt' }));
    const choice = screen.getByRole('combobox', { name: 'Passage' });
    act(() => {
      choice.focus();
    });
    late.open();
    await screen.findByText('late text');
    expect(choice).toHaveFocus();
  });

  it('LW-20 a read refused because the session changed removes the archive of the previous account', async () => {
    visit('?passage=2');
    render(
      <OwnerScope ownerTag={OWNER_TAG}>
        <ArchiveScreen storyId={STORY} ownerTag={OWNER_TAG} />
      </OwnerScope>,
      { wrapper: WithRouter },
    );
    const link = await screen.findByRole('link', { name: 'a.txt' });
    server.use(
      http.get('*/library/:document', () => refusal(409, 'web_owner_changed')),
    );
    await userEvent.click(link);
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText('a.txt')).not.toBeInTheDocument();
    expect(alert).toHaveTextContent('Your session needs refreshing');
  });
});

describe('the setup of a story', () => {
  const choice = () => screen.getByRole('combobox', { name: 'Passage' });

  it('LW-41 the archive of a story with no passage yet opens at its setup, by that name', async () => {
    serveSetup();
    show();
    expect(await screen.findByText('tides.md')).toBeVisible();
    expect(addressQuery().get('passage')).toBe('0');
    expect(choice()).toHaveTextContent('Setup');
    expect(
      screen.queryByText('This story has no passages yet.'),
    ).not.toBeInTheDocument();
  });

  it('LW-30 LW-41 a story with neither passage nor setup says that it has none yet', async () => {
    server.use(
      http.get('*/api/stories/:story/passages', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    show();
    expect(
      await screen.findByText('This story has no passages yet.'),
    ).toBeVisible();
    expect(addressQuery().get('passage')).toBeNull();
  });

  it('LW-41 offers the setup beside the passages afterwards', async () => {
    serveSetup([2, 1]);
    visit('?passage=2');
    const { user } = show();
    await screen.findByText('a.txt');
    await user.click(choice());
    await user.click(await screen.findByRole('option', { name: 'Setup' }));
    expect(await screen.findByText('tides.md')).toBeVisible();
    expect(addressQuery().get('passage')).toBe('0');
  });

  it('LW-41 the history calls passage 0 the setup', async () => {
    serveSetup([1]);
    server.use(
      http.get('*/passages/:number/library/:document/history', () =>
        HttpResponse.json([{ versionId: V2, passage: 0 }]),
      ),
    );
    visit(`?passage=1&document=${KEPT}&version=${V2}`);
    show();
    expect(
      await screen.findByRole('link', { name: 'Version from the setup' }),
    ).toBeVisible();
  });

  it('LW-41 the setup stands last, also where the archive is opened at it', async () => {
    serveSetup([2, 1]);
    visit('?passage=0');
    const { user } = show();
    await screen.findByText('tides.md');
    await user.click(choice());
    await screen.findByRole('option', { name: 'Passage 1' });
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['Passage 2', 'Passage 1', 'Setup']);
  });

  it('LW-42 the setup is read again when the reader comes back to the window', async () => {
    const setup = serveSetup();
    visit('?passage=0');
    show();
    await screen.findByText('tides.md');
    setup.path = 'world/storms.md';
    returnToWindow();
    expect(await screen.findByText('storms.md')).toBeVisible();
  });

  it('LW-42 the setup is read again each time it is shown', async () => {
    const setup = serveSetup([1]);
    visit('?passage=0');
    show();
    await screen.findByText('tides.md');
    act(() => {
      visit('?passage=1');
    });
    await screen.findByText('a.txt');
    setup.path = 'world/storms.md';
    act(() => {
      visit('?passage=0');
    });
    expect(await screen.findByText('storms.md')).toBeVisible();
  });
});
