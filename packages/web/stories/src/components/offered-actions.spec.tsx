import { screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import type { StartState } from '@offscreen/story-play/schemas';
import {
  accepted,
  id,
  OWNER_TAG,
  RECORD_KEY,
  refusal,
  startRecord,
  ACCOUNT_TAG,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { OfferedActions } from './offered-actions';

const failed = {
  state: 'failed',
  storyId: id(3),
  step: {
    state: 'failed',
    reason: 'deadline',
    retry: { attemptId: id(4), maximum: '1000' },
  },
} as const;

const show = (state: StartState) =>
  renderScoped(
    <OfferedActions
      state={state}
      ownerTag={OWNER_TAG}
      accountTag={ACCOUNT_TAG}
      clientKey={id(9)}
    />,
  );
const onRetry = (answer: () => Response | Promise<Response>) => {
  const sent: unknown[] = [];
  server.use(
    http.post(
      '*/api/stories/:storyId/attempts/:attemptId/retry',
      async ({ request }) => {
        sent.push(await request.json());
        return answer();
      },
    ),
  );
  return sent;
};
const retry = () => screen.getByRole('button', { name: 'Retry the opening' });

describe('the actions offered for a start', () => {
  it('STW-22 a playable start offers Open, a link to the story', () => {
    show({ state: 'playable', storyId: id(3) });
    expect(screen.getByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `/stories/${id(3)}`,
    );
  });

  it('STW-22 a start being written offers nothing', () => {
    const { container } = show({ state: 'being_started', storyId: id(3) });
    expect(container).toBeEmptyDOMElement();
  });

  it('STW-98 a set up start leads to the page of its story', () => {
    show({ state: 'set_up', storyId: id(3) });
    expect(
      screen.getByRole('link', { name: 'Open the story' }),
    ).toHaveAttribute('href', `/stories/${id(3)}`);
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('STW-98 STW-24 a failed setup offers the retry of the setup', () => {
    show({ ...failed, state: 'setup_failed' });
    expect(
      screen.getByRole('button', { name: 'Retry the setup' }),
    ).toBeInTheDocument();
  });

  it('STW-98 STW-22 a failed setup without a retry leads to the page of its story', () => {
    show({ state: 'setup_failed', storyId: id(3) });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: 'Open the story' }),
    ).toHaveAttribute('href', `/stories/${id(3)}`);
  });

  it('STW-22 a failed start offers a retry only where the server does', () => {
    show({ state: 'failed', storyId: id(3) });
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it('STW-20 STW-25 a start not found yet is never called not started, and only its own tab can send it again', () => {
    const elsewhere = show({ state: 'not_found' });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'no record of this start yet',
    );
    expect(
      screen.queryByText(/never started|nothing was/),
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    expect(screen.queryByText(/send this same start/)).not.toBeInTheDocument();
    elsewhere.unmount();
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9))),
    );
    show({ state: 'not_found' });
    expect(screen.getByRole('link', { name: /same start/ })).toHaveAttribute(
      'href',
      '/stories/new',
    );
  });

  it('STW-24 STW-30 a retry sends the reported maximum, keeps the focus while it waits, and is sent once', async () => {
    const answer = Promise.withResolvers<Response>();
    const sent = onRetry(() => answer.promise);
    show(failed);
    retry().focus();
    await userEvent.keyboard('{Enter}');
    await vi.waitFor(() => {
      expect(sent).toEqual([{ maximum: '1000' }]);
    });
    expect(screen.getByRole('status')).toHaveTextContent('Sending your retry');
    expect(retry()).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    answer.resolve(accepted({}));
    await vi.waitFor(() => {
      expect(screen.getByRole('status')).toBeEmptyDOMElement();
    });
    expect(sent).toHaveLength(1);
  });

  it.each([
    [
      'lost',
      () => HttpResponse.error(),
      'It is not yet known whether your retry was received.',
    ],
    [
      'refused',
      () => refusal(409, 'not_retryable'),
      'The retry was refused. Nothing was started.',
    ],
  ])(
    'STW-78 STW-30 a retry that was %s alerts, and can be pressed again',
    async (_name, answer, words) => {
      onRetry(answer);
      show(failed);
      await userEvent.click(retry());
      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(retry()).toBeEnabled();
    },
  );
});
