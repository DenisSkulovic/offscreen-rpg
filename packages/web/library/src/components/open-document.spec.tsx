import { useQuery } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  KEPT,
  OWNER_TAG,
  refusal,
  serveArchive,
  STORY,
  V2,
} from '../../test/fixtures/archive';
import { renderWithClient } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { browserArchive, documentOptions } from '../queries';
import { OpenDocument } from './open-document';

function Region() {
  const document = useQuery(
    documentOptions(browserArchive(STORY, OWNER_TAG), 2, {
      documentId: KEPT,
      versionId: V2,
    }),
  );
  return <OpenDocument document={document} />;
}

const answers = (path: string, text: string, content = 'present') => {
  server.use(
    http.get('*/passages/:number/library/:document', () =>
      HttpResponse.json({
        documentId: KEPT,
        path,
        versionId: V2,
        text,
        content,
      }),
    ),
  );
};

beforeEach(serveArchive);

describe('open document region', () => {
  it('LW-11 says the document is loading', () => {
    renderWithClient(<Region />);
    expect(
      screen.getByRole('status', { name: 'Loading the document' }),
    ).toBeVisible();
  });

  it('LW-5 renders a Markdown path as Markdown', async () => {
    answers('notes/a.MD', '# Heading in markdown');
    renderWithClient(<Region />);
    expect(
      await screen.findByRole('heading', { name: 'Heading in markdown' }),
    ).toBeVisible();
    expect(screen.getByRole('region', { name: 'notes/a.MD' })).toBeVisible();
  });

  it('LW-5 renders any other path as plain text', async () => {
    answers('notes/a.txt', '# Not a heading');
    renderWithClient(<Region />);
    expect(await screen.findByText('# Not a heading')).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Not a heading' }),
    ).not.toBeInTheDocument();
  });

  it.each([
    ['erased', 'The text of this version was erased.'],
    ['corrupt', 'The text of this version could not be read.'],
  ])(
    'LW-5 names %s text instead of showing it as empty',
    async (content, notice) => {
      answers('notes/a.txt', '', content);
      renderWithClient(<Region />);
      expect(await screen.findByText(notice)).toBeVisible();
      expect(screen.getByRole('status')).toHaveTextContent(notice);
    },
  );

  it('LW-12 a failed read is an alert with a retry', async () => {
    let fail = true;
    server.use(
      http.get('*/passages/:number/library/:document', () =>
        fail
          ? refusal(409, 'writing_unavailable')
          : HttpResponse.json({
              documentId: KEPT,
              path: 'notes/a.txt',
              versionId: V2,
              text: 'read at last',
              content: 'present',
            }),
      ),
    );
    renderWithClient(<Region />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('This document could not be read');
    fail = false;
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Try again' }),
    );
    expect(await screen.findByText('read at last')).toBeVisible();
  });

  it.todo('LW-6 a spoiler-sensitive version stays hidden until revealed');
});
