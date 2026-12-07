import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import { ArchiveScreen, type ArchiveSelection } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const OLD = id(11);
const HEAD = id(12);
const KEPT = id(21);
const GONE = id(22);

const summary = (documentId: string, path: string) => ({
  documentId,
  versionId: id(31),
  path,
  title: path,
  mediaType: 'text/plain',
  labels: [],
  utf8Bytes: 4,
});
const passage = (publicationId: string, sequence: number) => ({
  id: publicationId,
  sequence,
  passageOrdinal: sequence,
  paragraphs: [{ id: 'p', text: 'x' }],
  offeredIntentions: [{ ordinal: 0, label: 'Go' }],
});
const text = (documentId: string, body: string) => ({
  publicationId: OLD,
  edition: 1,
  documentId,
  versionId: id(31),
  path: 'notes/a.txt',
  text: body,
  start: 0,
  end: body.length,
});
const notFound = () =>
  HttpResponse.json(
    { type: 'about:blank', status: 404, code: 'not_available' },
    { status: 404 },
  );

let owners: (string | null)[];

beforeEach(() => {
  owners = [];
  window.history.replaceState(null, '', `/stories/${STORY}/archive`);
  server.use(
    http.get('*/api/stories/:story/publications', () =>
      HttpResponse.json({
        publications: [passage(HEAD, 2), passage(OLD, 1)],
      }),
    ),
    http.get('*/api/stories/:story/archive', ({ request }) => {
      owners.push(request.headers.get('X-Offscreen-Owner'));
      const asked =
        new URL(request.url).searchParams.get('publicationId') ?? HEAD;
      return HttpResponse.json({
        publicationId: asked,
        edition: asked === OLD ? 1 : 2,
        items: [
          summary(KEPT, 'notes/a.txt'),
          ...(asked === OLD ? [summary(GONE, 'notes/deleted.txt')] : []),
        ],
      });
    }),
    http.get('*/archive/:publication/documents/:document/history', () =>
      HttpResponse.json({ versions: [] }),
    ),
  );
});

function show(initial: ArchiveSelection = {}) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ArchiveScreen storyId={STORY} ownerTag={OWNER_TAG} initial={initial} />
    </QueryClientProvider>,
  );
  return userEvent.setup();
}
const open = (name: string) => screen.findByRole('button', { name });
const query = () => new URL(window.location.href).searchParams;

describe('archive screen', () => {
  it('keeps a historical selection although a newer head exists', async () => {
    show({ publication: OLD });
    await screen.findByText('Exact edition 1');
    await screen.findByRole('option', { name: /publication 2/ });
    expect(screen.getByRole('combobox')).toHaveValue(OLD);
    expect(query().get('publication')).toBe(OLD);
    expect(owners).toEqual([OWNER_TAG]);
  });

  it('resolves latest to a concrete publication and reaches a deleted document earlier', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', () =>
        HttpResponse.json(text(GONE, 'long gone')),
      ),
    );
    const user = show();
    await screen.findByText('Exact edition 2');
    expect(query().get('publication')).toBe(HEAD);
    expect(screen.queryByRole('button', { name: 'deleted.txt' })).toBeNull();
    await screen.findByRole('option', { name: /publication 1/ });
    await user.selectOptions(screen.getByRole('combobox'), OLD);
    await user.click(await open('deleted.txt'));
    expect(await screen.findByText('long gone')).toBeInTheDocument();
    expect(query().get('document')).toBe(GONE);
  });

  it('clears the display on a 404', async () => {
    server.use(
      http.get('*/archive/:publication/documents/:document', ({ params }) =>
        params.document === KEPT
          ? HttpResponse.json(text(KEPT, 'secret body'))
          : notFound(),
      ),
    );
    const user = show({ publication: OLD });
    await user.click(await open('a.txt'));
    await screen.findByText('secret body');
    await user.click(await open('deleted.txt'));
    await screen.findByText('This is not available.');
    expect(screen.queryByText('secret body')).toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Documents' })).toBeNull();
  });

  it('never lets a late response for one selection replace another', async () => {
    server.use(
      http.get(
        '*/archive/:publication/documents/:document',
        async ({ params }) => {
          if (params.document === KEPT) {
            await delay(80);
            return HttpResponse.json(text(KEPT, 'slow A'));
          }
          return HttpResponse.json(text(GONE, 'fast B'));
        },
      ),
    );
    const user = show({ publication: OLD });
    await user.click(await open('a.txt'));
    await user.click(await open('deleted.txt'));
    await screen.findByText('fast B');
    await delay(150);
    expect(screen.queryByText('slow A')).toBeNull();
    expect(screen.getByText('fast B')).toBeInTheDocument();
  });
});
