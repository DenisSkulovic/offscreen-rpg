import { useInfiniteQuery } from '@tanstack/react-query';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it } from 'vitest';
import {
  ARCHIVE,
  OWNER_TAG,
  refusal,
  serveArchive,
  STORY,
  summary,
} from '../../test/fixtures/archive';
import { renderWithClient, visit } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { browserArchive, passagesOptions } from '../queries';
import { PassagePicker } from './passage-picker';

function Region({ passage }: Readonly<{ passage: number }>) {
  const passages = useInfiniteQuery(
    passagesOptions(browserArchive(STORY, OWNER_TAG)),
  );
  return (
    <PassagePicker storyId={STORY} passage={passage} passages={passages} />
  );
}
function show(passage = 2) {
  visit(`?passage=${String(passage)}`);
  renderWithClient(<Region passage={passage} />);
  return userEvent.setup();
}
const combobox = () => screen.getByRole('combobox', { name: 'Passage' });
const passagesAnswer = (answer: (cursor: string | null) => Response) => {
  server.use(
    http.get('*/api/stories/:story/passages', ({ request }) =>
      answer(new URL(request.url).searchParams.get('cursor')),
    ),
  );
};

beforeEach(serveArchive);

describe('passages region', () => {
  it('LW-11 says the passages are loading, with the shown one selected', () => {
    show(7);
    expect(screen.getByText('Loading the passages')).toBeVisible();
    expect(combobox()).toHaveTextContent('Passage 7');
  });

  it('LW-3 LW-8 choosing a passage by keyboard adds a history entry for it', async () => {
    const user = show();
    await screen.findByRole('combobox', { name: 'Passage' });
    const entries = window.history.length;
    combobox().focus();
    await user.keyboard('{Enter}');
    await user.click(await screen.findByRole('option', { name: 'Passage 1' }));
    expect(window.location.search).toBe('?passage=1');
    expect(window.history.length).toBe(entries + 1);
  });

  it('LW-3 keeps a passage selected that the loaded list does not hold', async () => {
    const user = show(7);
    await waitFor(() => {
      expect(
        screen.queryByText('Loading the passages'),
      ).not.toBeInTheDocument();
    });
    await user.click(combobox());
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual([
      'Passage 7',
      'Passage 2',
      'Passage 1',
    ]);
  });

  it('LW-9 links to the latest passage', () => {
    show();
    expect(
      screen.getByRole('link', { name: 'Latest passage' }),
    ).toHaveAttribute('href', ARCHIVE);
  });

  it('LW-12 a failed read is an alert with a retry', async () => {
    let fail = true;
    passagesAnswer(() =>
      fail
        ? refusal(409, 'writing_unavailable')
        : HttpResponse.json({ items: [summary(2)] }),
    );
    const user = show();
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('The passages could not be loaded.');
    fail = false;
    await user.click(within(alert).getByRole('button', { name: 'Try again' }));
    await screen.findByRole('link', { name: 'Latest passage' });
    await expect.poll(() => screen.queryByRole('alert')).toBeNull();
  });

  it('LW-12 passages whose refresh fails stay to choose from, with a notice', async () => {
    let fail = false;
    passagesAnswer(() =>
      fail
        ? refusal(409, 'writing_unavailable')
        : HttpResponse.json({ items: [summary(2), summary(1)] }),
    );
    visit('?passage=2');
    const { client } = renderWithClient(<Region passage={2} />);
    await waitFor(() => {
      expect(
        screen.queryByText('Loading the passages'),
      ).not.toBeInTheDocument();
    });
    fail = true;
    await act(() => client.invalidateQueries());
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The passages could not be refreshed.',
    );
    const user = userEvent.setup();
    await user.click(combobox());
    expect(
      await screen.findByRole('option', { name: 'Passage 1' }),
    ).toBeVisible();
    fail = false;
    await user.keyboard('{Escape}');
    await user.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
  });

  it('LW-16 older passages are read when the reader asks, and after the last ones the focus is on the choice', async () => {
    passagesAnswer((cursor) =>
      HttpResponse.json(
        cursor
          ? { items: [summary(1)] }
          : { items: [summary(2)], next: 'older' },
      ),
    );
    const user = show();
    await user.click(
      await screen.findByRole('button', { name: 'Older passages' }),
    );
    await expect
      .poll(() => screen.queryByRole('button', { name: 'Older passages' }))
      .toBeNull();
    expect(combobox()).toHaveFocus();
    await user.click(combobox());
    expect(
      await screen.findByRole('option', { name: 'Passage 1' }),
    ).toBeVisible();
  });

  it('LW-12 LW-16 older passages that fail are an alert of their own', async () => {
    passagesAnswer((cursor) =>
      cursor
        ? refusal(409, 'writing_unavailable')
        : HttpResponse.json({ items: [summary(2)], next: 'older' }),
    );
    const user = show();
    await user.click(
      await screen.findByRole('button', { name: 'Older passages' }),
    );
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Older passages could not be loaded.',
    );
    expect(screen.getAllByRole('alert')).toHaveLength(1);
  });
});
