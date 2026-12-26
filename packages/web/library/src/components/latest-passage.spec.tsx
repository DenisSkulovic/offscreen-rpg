import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  OWNER_TAG,
  refusal,
  serveArchive,
  STORY,
  summary,
} from '../../test/fixtures/archive';
import {
  addressQuery,
  renderWithClient,
  returnToWindow,
  visit,
} from '../../test/fixtures/render';
import { server } from '../../test/server';
import { browserArchive } from '../queries';
import { LatestPassage } from './latest-passage';

const show = () =>
  renderWithClient(
    <LatestPassage archive={browserArchive(STORY, OWNER_TAG)} />,
  );
const passagesAnswer = (answer: () => Response) => {
  server.use(http.get('*/api/stories/:story/passages', answer));
};

beforeEach(() => {
  visit('');
  serveArchive();
});

afterEach(() => {
  vi.useRealTimers();
});

describe('an archive opened without a passage', () => {
  it('LW-2 LW-11 says it is finding the latest passage, then names it in the address', async () => {
    show();
    expect(screen.getByText('Finding the latest passage')).toBeVisible();
    await waitFor(() => {
      expect(addressQuery().get('passage')).toBe('2');
    });
  });

  it('LW-12 a passage that cannot be found is an alert with a retry', async () => {
    let fail = true;
    passagesAnswer(() =>
      fail
        ? refusal(409, 'writing_unavailable')
        : HttpResponse.json({ items: [summary(2)] }),
    );
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The latest passage could not be loaded.',
    );
    fail = false;
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    await waitFor(() => {
      expect(addressQuery().get('passage')).toBe('2');
    });
  });

  it('LW-30 a story with no passages yet says so, and calls nothing unavailable', async () => {
    passagesAnswer(() => HttpResponse.json({ items: [] }));
    show();
    expect(
      await screen.findByText('This story has no passages yet.'),
    ).toBeVisible();
    expect(screen.queryByText(/not available/i)).not.toBeInTheDocument();
    expect(addressQuery().has('passage')).toBe(false);
  });

  it('LW-30 the first passage published meanwhile is found when the reader comes back', async () => {
    passagesAnswer(() => HttpResponse.json({ items: [] }));
    show();
    await screen.findByText('This story has no passages yet.');
    passagesAnswer(() => HttpResponse.json({ items: [summary(1)] }));
    vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + 60_000 });
    returnToWindow();
    await waitFor(() => {
      expect(addressQuery().get('passage')).toBe('1');
    });
  });

  it('LW-14 a story that is not there is not available, without a link that leads back here', async () => {
    passagesAnswer(() => refusal(404, 'not_found'));
    show();
    expect(await screen.findByText(/not available/i)).toBeVisible();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
