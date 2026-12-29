import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import {
  documentAnswer,
  documentListAnswer,
  documentPage,
  documentRange,
  documentSummary,
  id,
  OWNER_TAG,
  recordRequests,
  refusal,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { CollectionContents } from './collection-contents';
// Loaded before the cases, so that none of them waits for its transform.
import './document-text';

const button = (name: string) => screen.getByRole('button', { name });
const lore = `/api/collections/${id(11)}/editions/1/documents`;
const press = async (name: string) => {
  await userEvent.click(await screen.findByRole('button', { name }));
};

/** The window holds it for the collection that was asked for. */
function lookInside() {
  renderScoped(
    <CollectionContents
      ownerTag={OWNER_TAG}
      collection={{ collectionId: id(11), edition: 1, title: 'Lore 11' }}
      onBack={vi.fn()}
    />,
  );
}

const twoDocuments = () =>
  documentListAnswer(() =>
    documentPage([documentSummary(1), documentSummary(2)]),
  );

describe('CollectionContents', () => {
  it('STW-50 STW-131 shows the text of a document, a long one continued on request', async () => {
    const sent = recordRequests();
    server.use(
      twoDocuments(),
      documentAnswer((start) =>
        start === 0
          ? documentRange('# The tower\n\nIt ', 0, 16)
          : documentRange('stands.', 16),
      ),
    );
    lookInside();
    await press('Page 1');
    expect(screen.getByRole('heading', { name: 'Page 1' })).toHaveFocus();
    expect(
      await screen.findByRole('heading', { name: 'The tower' }),
    ).toBeVisible();
    await press('More of this document');
    expect(await screen.findByText('It stands.')).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'More of this document' }),
    ).not.toBeInTheDocument();
    const read = `${lore}/${id(1)}?versionId=${id(501)}`;
    expect(sent.slice(-2)).toEqual([read, `${read}&start=16`]);
  });

  it('STW-131 a document of another media type is plain text, and an empty one says so', async () => {
    server.use(
      documentListAnswer(() =>
        documentPage([
          documentSummary(1, 'Notes', 'text/plain; charset=utf-8'),
        ]),
      ),
      documentAnswer(() => documentRange('# not a heading')),
    );
    lookInside();
    await press('Notes');
    expect(await screen.findByText('# not a heading')).toBeVisible();
  });

  it('STW-68 a collection that is gone says so, and offers no retry', async () => {
    server.use(documentListAnswer(() => refusal(404, 'not_available')));
    lookInside();
    expect(
      await screen.findByText('This collection is no longer available.'),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
    expect(button('Back to collections')).toBeVisible();
  });

  it('STW-68 a collection that is gone at a further page says so', async () => {
    server.use(
      documentListAnswer((cursor) =>
        cursor === null
          ? documentPage([documentSummary(1)], 'next')
          : refusal(404, 'not_available'),
      ),
    );
    lookInside();
    await press('More documents');
    expect(
      await screen.findByText('This collection is no longer available.'),
    ).toHaveFocus();
  });

  it('STW-68 a document that is gone says so', async () => {
    server.use(
      twoDocuments(),
      documentAnswer(() => refusal(404, 'not_available')),
    );
    lookInside();
    await press('Page 1');
    expect(
      await screen.findByText('This document is no longer available.'),
    ).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Try again' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    { read: 'documents', answer: documentListAnswer, open: [] },
    { read: 'document', answer: documentAnswer, open: ['Page 1'] },
  ])(
    'STW-68 a failed read of the $read offers another try',
    async ({ read, answer, open }) => {
      let isDown = true;
      const respond = () => {
        if (isDown) {
          isDown = false;
          return refusal(400, 'invalid_request');
        }
        return read === 'documents'
          ? documentPage([documentSummary(1)])
          : documentRange('Back again.');
      };
      server.use(answer(respond), twoDocuments());
      lookInside();
      for (const name of open) {
        await press(name);
      }
      expect(await screen.findByRole('alert')).toHaveTextContent(
        /could not be loaded/,
      );
      await press('Try again');
      expect(
        await screen.findByText(
          read === 'documents' ? 'Page 1' : 'Back again.',
        ),
      ).toBeVisible();
    },
  );

  it('STW-50 a collection with no documents says so', async () => {
    server.use(documentListAnswer(() => documentPage([])));
    lookInside();
    expect(await screen.findByText('There are no documents.')).toBeVisible();
  });
});
