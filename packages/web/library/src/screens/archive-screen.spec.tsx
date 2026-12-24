import { OwnerScope } from '@offscreen/authn-web';
import type { DehydratedState } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ARCHIVE,
  entry,
  gate,
  GONE,
  KEPT,
  OWNER_TAG,
  refusal,
  serveArchive,
  STORY,
  V1,
  V2,
} from '../../test/fixtures/archive';
import {
  addressQuery,
  renderWithClient,
  visit,
} from '../../test/fixtures/render';
import { server } from '../../test/server';
import { loadArchive } from '../server/load-archive';
import { ArchiveScreen } from './archive-screen';

vi.mock('server-only', () => ({}));

function show(initial?: DehydratedState) {
  const view = renderWithClient(
    <ArchiveScreen
      storyId={STORY}
      ownerTag={OWNER_TAG}
      {...(initial && { initial })}
    />,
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

  it('LW-4 LW-7 shows the documents of passage 0, before the first passage', async () => {
    visit('?passage=0');
    show();
    expect(await screen.findByText('a.txt')).toBeVisible();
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

  it('LW-2 resolves latest to the newest passage and names it in the address', async () => {
    const entries = window.history.length;
    show();
    expect(
      screen.getByRole('status', { name: 'Finding the latest passage' }),
    ).toBeVisible();
    await waitFor(() => {
      expect(addressQuery().get('passage')).toBe('2');
    });
    expect(await screen.findByText('a.txt')).toBeVisible();
    expect(screen.queryByText('deleted.txt')).not.toBeInTheDocument();
    expect(window.history.length).toBe(entries);
  });

  it('LW-2 LW-12 a latest passage that cannot be read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get('*/api/stories/:story/passages', () =>
        fail ? refusal(409, 'writing_unavailable') : undefined,
      ),
    );
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The latest passage could not be read');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('a.txt')).toBeVisible();
  });

  it('LW-4 opens a document version exactly', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V1}`);
    show();
    expect(await screen.findByText(`body of ${KEPT} at ${V1}`)).toBeVisible();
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

  it('LW-4 LW-8 opens an earlier version from the history', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    const { user } = show();
    await user.click(
      await screen.findByRole('link', { name: 'Version from passage 1' }),
    );
    expect(await screen.findByText(`body of ${KEPT} at ${V1}`)).toBeVisible();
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

  it('LW-12 LW-23 a failed documents read is an alert with a retry, and the passages stay usable', async () => {
    visit('?passage=2');
    let fail = true;
    let sent = 0;
    server.use(
      http.get('*/passages/:number/library', () => {
        sent += 1;
        return fail
          ? refusal(503, 'unavailable')
          : HttpResponse.json({ items: [entry(KEPT, 'notes/a.txt')] });
      }),
    );
    const { user } = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The documents could not be read');
    expect(sent).toBe(2);
    expect(screen.getByRole('combobox', { name: 'Passage' })).toBeVisible();
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('a.txt')).toBeVisible();
  });

  it('LW-12 a failed history read is an alert with a retry beside the open document', async () => {
    visit(`?passage=2&document=${KEPT}&version=${V2}`);
    server.use(
      http.get('*/library/:document/history', () =>
        refusal(503, 'writing_unavailable'),
      ),
    );
    show();
    expect(await screen.findByText(`body of ${KEPT} at ${V2}`)).toBeVisible();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The version history could not be read',
    );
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

  it('LW-14 an address naming a document without a passage is not available', () => {
    visit(`?document=${KEPT}&version=${V2}`);
    show();
    expect(screen.getByText(/not available/i)).toBeVisible();
  });

  it('LW-14 a story with no passages is not available', async () => {
    server.use(
      http.get('*/api/stories/:story/passages', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    show();
    expect(await screen.findByText(/not available/i)).toBeVisible();
    expect(
      screen.queryByRole('link', { name: /latest/ }),
    ).not.toBeInTheDocument();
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
    let reads = 0;
    server.use(
      http.get('*/passages/:number/library', () => {
        reads += 1;
        return HttpResponse.json({ items: [] });
      }),
    );
    show(first.initial);
    expect(await screen.findByText('a.txt')).toBeVisible();
    expect(reads).toBe(0);
  });

  it('LW-16 the reader extends a long list of documents', async () => {
    visit('?passage=2');
    server.use(
      http.get('*/passages/:number/library', ({ request }) => {
        const cursor = new URL(request.url).searchParams.get('cursor');
        return cursor
          ? HttpResponse.json({ items: [entry(GONE, 'notes/more.txt')] })
          : HttpResponse.json({
              items: [entry(KEPT, 'notes/a.txt')],
              next: 'notes/a.txt',
            });
      }),
    );
    const { user } = show();
    await screen.findByText('a.txt');
    await user.click(screen.getByRole('button', { name: 'More documents' }));
    expect(await screen.findByText('more.txt')).toBeVisible();
  });

  it('LW-20 a read refused because the session changed removes the archive of the previous account', async () => {
    visit('?passage=2');
    render(
      <OwnerScope ownerTag={OWNER_TAG}>
        <ArchiveScreen storyId={STORY} ownerTag={OWNER_TAG} />
      </OwnerScope>,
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

  it.todo('LW-17 keyboard operation at a 320 CSS pixel viewport');
});
