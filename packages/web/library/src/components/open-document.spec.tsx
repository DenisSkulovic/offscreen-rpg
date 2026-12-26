import { useQuery } from '@tanstack/react-query';
import { screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  KEPT,
  OWNER_TAG,
  refusal,
  serveArchive,
  STORY,
  V1,
  V2,
} from '../../test/fixtures/archive';
import { renderWithClient } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { browserArchive, documentOptions } from '../queries';
import { OpenDocument } from './open-document';

const BREAKS = 'text that breaks the viewer';
vi.mock(import('@offscreen/document-viewer'), async (original) => {
  const viewer = await original();
  return {
    ...viewer,
    DocumentViewer: (props) => {
      if (props.body === BREAKS) {
        throw new Error('a defect of the viewer');
      }
      return viewer.DocumentViewer(props);
    },
  };
});

function Region({ versionId = V2 }: { versionId?: string }) {
  const document = useQuery(
    documentOptions(browserArchive(STORY, OWNER_TAG), 2, {
      documentId: KEPT,
      versionId,
    }),
  );
  return <OpenDocument document={document} />;
}

const answers = (path: string, text: string, content = 'present') => {
  server.use(
    http.get('*/passages/:number/library/:document', ({ request }) =>
      HttpResponse.json({
        documentId: KEPT,
        path,
        versionId: new URL(request.url).searchParams.get('versionId'),
        text,
        content,
      }),
    ),
  );
};

beforeEach(serveArchive);
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('open document region', () => {
  it('LW-11 says the document is loading', () => {
    renderWithClient(<Region />);
    expect(screen.getByText('Loading the document')).toBeVisible();
  });

  it('LW-5 LW-33 renders a Markdown path as Markdown', async () => {
    answers('notes/a.MD', '# Heading in markdown');
    renderWithClient(<Region />);
    expect(
      await screen.findByRole('heading', { name: 'Heading in markdown' }),
    ).toBeVisible();
    expect(screen.getByRole('region', { name: 'notes/a.MD' })).toBeVisible();
    expect(screen.getByText('notes/a.MD')).toHaveAttribute('dir', 'auto');
  });

  it('LW-5 renders any other path as plain text', async () => {
    answers('notes/a.txt', '# Not a heading');
    renderWithClient(<Region />);
    expect(await screen.findByText('# Not a heading')).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Not a heading' }),
    ).not.toBeInTheDocument();
  });

  it.todo('LW-5 follows the media type of the document, not its name');

  it.each([
    ['erased', 'The text of this version was erased.'],
    ['corrupt', 'The text of this version could not be read.'],
  ])(
    'LW-27 names %s text instead of showing it as empty',
    async (content, notice) => {
      answers('notes/a.txt', '', content);
      renderWithClient(<Region />);
      expect(await screen.findByText(notice)).toBeVisible();
    },
  );

  it.fails.each(['notes/a.md', 'notes/a.txt'])(
    'LW-35 says that %s is empty',
    async (path) => {
      answers(path, '');
      renderWithClient(<Region />);
      await screen.findByRole('heading', { name: path });
      expect(screen.getByText(/no content|empty/i)).toBeVisible();
    },
  );

  it('LW-24 text that cannot be shown says so and is reported once, and another version is shown again', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    answers('notes/a.txt', BREAKS);
    const view = renderWithClient(<Region />);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This version cannot be shown.',
    );
    expect(screen.getByRole('heading', { name: 'notes/a.txt' })).toBeVisible();
    answers('notes/a.txt', 'an earlier text');
    view.rerender(<Region versionId={V1} />);
    expect(await screen.findByText('an earlier text')).toBeVisible();
    expect(reportError.mock.calls).toEqual([
      [new Error('a defect of the viewer')],
    ]);
  });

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
    expect(alert).toHaveTextContent('The document could not be loaded.');
    fail = false;
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Try again' }),
    );
    expect(await screen.findByText('read at last')).toBeVisible();
  });

  it.todo('LW-6 a spoiler-sensitive version stays hidden until revealed');
});
