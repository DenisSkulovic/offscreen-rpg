import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import {
  id,
  OWNER_TAG,
  RECORD_KEY as KEY,
  refusal,
  startRecord,
} from '../../test/fixtures/api';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { LaunchStatusScreen } from './launch-status-screen';

const answer = (body: object) => {
  server.use(
    http.get('*/api/stories/starts/:clientKey', () => HttpResponse.json(body)),
  );
};
const show = () =>
  renderScoped(<LaunchStatusScreen clientKey={id(9)} ownerTag={OWNER_TAG} />);

describe('Start status', () => {
  it('STW-22 shows a start as being written, with the Storyteller activity', async () => {
    answer({
      state: 'being_started',
      storyId: id(3),
      step: { state: 'writing', activity: 'drafting' },
    });
    show();
    expect(await screen.findByText(/being written/)).toHaveTextContent(
      'drafting',
    );
    expect(screen.queryByRole('link')).not.toHaveTextContent('Open');
  });

  it('STW-23 STW-22 a playable start shows an explicit Open for the story', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify(startRecord(id(9))));
    answer({ state: 'playable', storyId: id(3) });
    show();
    expect(await screen.findByRole('link', { name: 'Open' })).toHaveAttribute(
      'href',
      `/stories/${id(3)}`,
    );
    expect(screen.getByRole('status')).toHaveTextContent('ready');
    await waitFor(() => {
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
    });
  });

  it('STW-24 a failed start says so and retries its opening with the reported maximum', async () => {
    answer({
      state: 'failed',
      storyId: id(3),
      step: {
        state: 'failed',
        reason: 'deadline',
        retry: { attemptId: id(4), maximum: '1000' },
      },
    });
    let sent: unknown;
    server.use(
      http.post(
        '*/api/stories/:storyId/attempts/:attemptId/retry',
        async ({ request }) => {
          sent = await request.json();
          return HttpResponse.json({});
        },
      ),
    );
    show();
    expect(
      await screen.findByText(/opening of your story failed/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry the opening' }),
    );
    await waitFor(() => {
      expect(sent).toEqual({ maximum: '1000' });
    });
  });

  it.each([
    ['maximum_changed', 409, 'Retry the opening again.'],
    ['not_retryable', 409, 'The retry was refused.'],
  ])(
    'STW-24 STW-30 alerts a retry refused as %s, and reads the start again',
    async (code, status, words) => {
      let reads = 0;
      server.use(
        http.get('*/api/stories/starts/:clientKey', () => {
          reads += 1;
          return HttpResponse.json({
            state: 'failed',
            storyId: id(3),
            step: {
              state: 'failed',
              reason: 'deadline',
              retry: { attemptId: id(4), maximum: '1000' },
            },
          });
        }),
        http.post('*/api/stories/:storyId/attempts/:attemptId/retry', () =>
          refusal(status, code),
        ),
      );
      show();
      await userEvent.click(
        await screen.findByRole('button', { name: 'Retry the opening' }),
      );
      expect(await screen.findByRole('alert')).toHaveTextContent(words);
      expect(reads).toBe(2);
    },
  );

  it.each([
    ['whose connection is lost', () => HttpResponse.error(), false],
    ['that times out', () => HttpResponse.json({}), true],
    ['answered by a server failure', () => refusal(500, 'internal'), false],
    [
      'whose outcome the server does not know',
      () => refusal(503, 'outcome_unknown'),
      false,
    ],
  ])(
    'STW-24 a retry %s reads as not known, never as nothing started',
    async (_name, respond, timedOut) => {
      let sent = 0;
      answer({
        state: 'failed',
        storyId: id(3),
        step: {
          state: 'failed',
          reason: 'deadline',
          retry: { attemptId: id(4), maximum: '1000' },
        },
      });
      server.use(
        http.post('*/api/stories/:storyId/attempts/:attemptId/retry', () => {
          sent += 1;
          return respond();
        }),
      );
      show();
      const retry = await screen.findByRole('button', {
        name: 'Retry the opening',
      });
      if (timedOut) {
        // The deadline of the next request, the retry, has already passed.
        vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(
          AbortSignal.abort(new DOMException('late', 'TimeoutError')),
        );
      }
      await userEvent.click(retry);
      const alert = await screen.findByRole('alert');
      expect(alert).toHaveTextContent(
        'It is not yet known whether your retry was received.',
      );
      expect(alert).not.toHaveTextContent(/refused|nothing was started/i);
      expect(sent).toBe(1);
    },
  );

  it('STW-25 a read that finds nothing shows the start as not found yet, keeps the record and can be checked again', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify(startRecord(id(9))));
    answer({ state: 'not_found' });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'no record of this start yet',
    );
    expect(screen.queryByText(/never started|nothing was started/)).toBeNull();
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(screen.getByRole('link', { name: /same start/ })).toHaveAttribute(
      'href',
      '/stories/new',
    );
    answer({ state: 'being_started', storyId: id(3) });
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    expect(await screen.findByText(/being written/)).toBeVisible();
    await waitFor(() => {
      expect(window.sessionStorage.getItem(KEY)).toBeNull();
    });
  });

  it('STW-25 a failed read is uncertain, keeps the record and can be checked again', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify(startRecord(id(9))));
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => HttpResponse.error()),
    );
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Do not begin it again',
    );
    expect(window.sessionStorage.getItem(KEY)).not.toBeNull();
    expect(screen.queryByText(/never started/)).not.toBeInTheDocument();
    answer({ state: 'playable', storyId: id(3) });
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    expect(await screen.findByRole('link', { name: 'Open' })).toBeVisible();
  });

  it('STW-27 frames the screen with the story once the status names it, without a new read', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => {
        reads += 1;
        return HttpResponse.json({ state: 'playable', storyId: id(3) });
      }),
    );
    renderScoped(
      <LaunchStatusScreen
        clientKey={id(9)}
        ownerTag={OWNER_TAG}
        renderFrame={(storyId, body) => (
          <div data-testid="frame" data-story={storyId ?? ''}>
            {body}
          </div>
        )}
      />,
    );
    await screen.findByRole('link', { name: 'Open' });
    expect(screen.getByTestId('frame')).toHaveAttribute('data-story', id(3));
    expect(reads).toBe(1);
  });
});
