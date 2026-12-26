import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import {
  id,
  OWNER_TAG,
  RECORD_KEY as KEY,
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

  it('STW-22 a playable start shows an explicit Open for the story', async () => {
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

  // Not built: the screen says only that the opening failed.
  it.fails('STW-85 a failed start says why its opening failed', async () => {
    answer({
      state: 'failed',
      storyId: id(3),
      step: {
        state: 'failed',
        reason: 'deadline',
        retry: { attemptId: id(4), maximum: '1000' },
      },
    });
    show();
    expect(await screen.findByText(/^The opening of/)).toBeVisible();
    expect(document.body).toHaveTextContent(/too long|in time/);
  });

  it('STW-24 a failed start says so, and its retry has the start read again', async () => {
    const failed = {
      state: 'failed',
      storyId: id(3),
      step: {
        state: 'failed',
        reason: 'deadline',
        retry: { attemptId: id(4), maximum: '1000' },
      },
    };
    answer(failed);
    server.use(
      http.post('*/api/stories/:storyId/attempts/:attemptId/retry', () => {
        answer({ state: 'being_started', storyId: id(3) });
        return HttpResponse.json({});
      }),
    );
    show();
    expect(
      await screen.findByText(/opening of your story failed/),
    ).toBeVisible();
    await userEvent.click(
      screen.getByRole('button', { name: 'Retry the opening' }),
    );
    expect(await screen.findByText(/being written/)).toBeVisible();
  });

  it('STW-20 STW-25 a read that finds nothing shows the start as not found yet, keeps the record and can be checked again', async () => {
    window.sessionStorage.setItem(KEY, JSON.stringify(startRecord(id(9))));
    answer({ state: 'not_found' });
    show();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'no record of this start yet',
    );
    expect(
      screen.queryByText(/never started|nothing was started/),
    ).not.toBeInTheDocument();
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

  it('STW-20 STW-25 a failed read is uncertain, keeps the record and can be checked again', async () => {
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

  it.each([
    ['found nothing', () => HttpResponse.json({ state: 'not_found' })],
    ['failed', () => HttpResponse.error()],
  ])(
    'STW-25 STW-30 after a read that %s, the check keeps the focus while it reads again',
    async (_name, first) => {
      server.use(http.get('*/api/stories/starts/:clientKey', first));
      show();
      await screen.findByRole('alert');
      server.use(
        http.get(
          '*/api/stories/starts/:clientKey',
          () => new Promise<never>(() => undefined),
        ),
      );
      const check = screen.getByRole('button', { name: 'Check status' });
      check.focus();
      await userEvent.keyboard('{Enter}');
      await waitFor(() => {
        expect(screen.getByRole('status')).toHaveTextContent(/./);
        expect(check).toHaveAttribute('aria-disabled', 'true');
      });
      expect(check).toHaveFocus();
    },
  );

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
