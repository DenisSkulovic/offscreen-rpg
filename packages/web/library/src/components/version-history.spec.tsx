import { useQuery } from '@tanstack/react-query';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ARCHIVE,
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
import { browserArchive, historyOptions } from '../queries';
import { VersionHistory } from './version-history';

function Region({ passage = 2 }: { passage?: number }) {
  const history = useQuery(
    historyOptions(browserArchive(STORY, OWNER_TAG), passage, KEPT),
  );
  return (
    <VersionHistory
      storyId={STORY}
      passage={passage}
      open={{ documentId: KEPT, versionId: V2 }}
      history={history}
    />
  );
}
const historyAnswers = (answer: () => Response) => {
  server.use(http.get('*/library/:document/history', answer));
};
const region = () => screen.findByRole('region', { name: 'Version history' });

beforeEach(serveArchive);

describe('version history region', () => {
  it('LW-11 says the history is loading', () => {
    renderWithClient(<Region />);
    expect(screen.getByText('Loading the version history')).toBeVisible();
  });

  it('LW-4 lists the versions newest first, each at its passage, the open one current', async () => {
    renderWithClient(<Region />);
    const links = await within(await region()).findAllByRole('link');
    expect(links.map((l) => l.textContent)).toEqual([
      'Version from passage 2',
      'Version from passage 1',
    ]);
    expect(links.map((l) => l.getAttribute('href'))).toEqual([
      `${ARCHIVE}?passage=2&document=${KEPT}&version=${V2}`,
      `${ARCHIVE}?passage=1&document=${KEPT}&version=${V1}`,
    ]);
    expect(links.map((l) => l.getAttribute('aria-current'))).toEqual([
      'true',
      null,
    ]);
    expect(
      screen.queryByText('This document has no earlier versions.'),
    ).not.toBeInTheDocument();
  });

  it('LW-13 a document with one version has no earlier versions', async () => {
    historyAnswers(() => HttpResponse.json([{ versionId: V2, passage: 2 }]));
    renderWithClient(<Region />);
    expect(
      await screen.findByText('This document has no earlier versions.'),
    ).toBeVisible();
  });

  it('LW-12 a failed read is an alert with a retry', async () => {
    let fail = true;
    historyAnswers(() =>
      fail
        ? refusal(409, 'writing_unavailable')
        : HttpResponse.json([{ versionId: V2, passage: 2 }]),
    );
    renderWithClient(<Region />);
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The version history could not be loaded.');
    fail = false;
    await userEvent.click(
      within(alert).getByRole('button', { name: 'Try again' }),
    );
    expect(
      await screen.findByRole('link', { name: 'Version from passage 2' }),
    ).toBeVisible();
  });

  it('LW-12 Try again as of another passage keeps the focus while the history is read', async () => {
    const view = renderWithClient(<Region />);
    await screen.findByRole('link', { name: 'Version from passage 2' });
    historyAnswers(() => refusal(409, 'writing_unavailable'));
    view.rerender(<Region passage={1} />);
    const again = await screen.findByRole('button', { name: 'Try again' });
    server.use(
      http.get('*/library/:document/history', () => delay('infinite')),
    );
    await userEvent.click(again);
    await waitFor(() => {
      expect(again).toHaveAttribute('aria-disabled', 'true');
    });
    expect(again).toHaveFocus();
  });
});
