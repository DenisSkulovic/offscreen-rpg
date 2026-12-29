import { focusManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  id,
  OWNER_TAG,
  RECORD_KEY as KEY,
  accepted,
  startRecord,
  ACCOUNT_TAG,
} from '../../test/fixtures/api';
import {
  FakeEventSource,
  openStream,
  openStreams,
  stubEventSource,
} from '../../test/fixtures/event-source';
import { renderScoped } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { LaunchStatusScreen } from './launch-status-screen';

const answer = (body: object) => {
  server.use(
    http.get('*/api/stories/starts/:clientKey', () => HttpResponse.json(body)),
  );
};
const show = () =>
  renderScoped(
    <LaunchStatusScreen
      clientKey={id(9)}
      ownerTag={OWNER_TAG}
      accountTag={ACCOUNT_TAG}
    />,
  );

/** The title the route gave the page before the screen was shown. */
const routeTitle = () => {
  const title = document.createElement('title');
  title.textContent = 'Starting a story';
  document.head.replaceChildren(title);
};
const writing = { state: 'being_started', storyId: id(3) };
const failedStart = {
  state: 'failed',
  storyId: id(3),
  step: {
    state: 'failed',
    reason: 'deadline',
    retry: { attemptId: id(4), maximum: '1000' },
  },
};

describe('Start status', () => {
  beforeEach(() => {
    stubEventSource();
    routeTitle();
  });
  afterEach(() => {
    focusManager.setFocused(undefined);
    vi.unstubAllGlobals();
  });

  it('STW-92 STW-93 listens to the story while it is written, reads at each opening and message, and names the end in a hidden tab', async () => {
    let reads = 0;
    let state: object = { state: 'not_found' };
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => {
        reads += 1;
        return HttpResponse.json(state);
      }),
    );
    show();
    await screen.findByRole('alert');
    expect(FakeEventSource.opened).toHaveLength(0);
    state = writing;
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    await waitFor(() => {
      expect(openStreams()).toHaveLength(1);
    });
    expect(openStream().url).toBe(
      `/api/stories/${id(3)}/events?owner=${encodeURIComponent(OWNER_TAG)}`,
    );
    const before = reads;
    openStream().open();
    await waitFor(() => {
      expect(reads).toBe(before + 1);
    });
    expect(document.title).toBe('Starting a story');
    focusManager.setFocused(false);
    state = { state: 'playable', storyId: id(3) };
    openStream().send(id(3));
    await waitFor(() => {
      expect(document.title).toBe('Your story is ready · Storyhand');
    });
    expect(openStreams()).toHaveLength(0);
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('STW-92 closes the stream when the page goes', async () => {
    answer(writing);
    const { unmount } = show();
    await waitFor(() => {
      expect(openStreams()).toHaveLength(1);
    });
    unmount();
    expect(openStreams()).toHaveLength(0);
  });

  it('STW-92 closes the stream when a read is refused', async () => {
    answer(writing);
    const { client } = show();
    await waitFor(() => {
      expect(openStreams()).toHaveLength(1);
    });
    server.use(
      http.get('*/api/stories/starts/:clientKey', () =>
        HttpResponse.json({ code: 'unauthenticated' }, { status: 401 }),
      ),
    );
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(openStreams()).toHaveLength(0);
    });
  });

  it('STW-98 STW-92 STW-93 listens while the setup is written and names its end in the title', async () => {
    answer({ state: 'being_set_up', storyId: id(3) });
    const { client } = show();
    await waitFor(() => {
      expect(openStreams()).toHaveLength(1);
    });
    expect(document.body).toHaveTextContent('You can leave this page');
    answer({ state: 'set_up', storyId: id(3) });
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(document.title).toBe('Your story is set up · Storyhand');
    });
    expect(openStreams()).toHaveLength(0);
  });

  it('STW-93 names a failed opening in the title, and not while the latest read failed', async () => {
    answer(failedStart);
    const { client } = show();
    await waitFor(() => {
      expect(document.title).toBe(
        'The opening of your story failed · Storyhand',
      );
    });
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => HttpResponse.error()),
    );
    await act(() => client.invalidateQueries());
    await waitFor(() => {
      expect(document.title).toBe('Starting a story');
    });
  });

  it('STW-94 says while the story is written that one may leave and find it in My stories', async () => {
    answer({ state: 'not_found' });
    show();
    await screen.findByRole('alert');
    expect(document.body).not.toHaveTextContent('You can leave this page');
    answer(writing);
    await userEvent.click(screen.getByRole('button', { name: 'Check status' }));
    expect(
      await screen.findByText(/You can leave this page/),
    ).toHaveTextContent('My stories');
    expect(screen.getByRole('link', { name: 'My stories' })).toHaveAttribute(
      'href',
      '/stories',
    );
  });

  it('STW-82 STW-30 keeps saying that it checks and could not read while it tries again', async () => {
    server.use(
      http.get('*/api/stories/starts/:clientKey', () => HttpResponse.error()),
    );
    const { client } = show();
    await screen.findByRole('alert');
    server.use(
      http.get(
        '*/api/stories/starts/:clientKey',
        () => new Promise<never>(() => undefined),
      ),
    );
    act(() => {
      client.invalidateQueries().catch(() => undefined);
    });
    await waitFor(() => {
      expect(client.isFetching()).toBe(1);
    });
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Do not begin it again',
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Checking whether your story started.',
    );
  });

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
    expect(
      screen.queryByRole('link', { name: 'Open' }),
    ).not.toBeInTheDocument();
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

  it('STW-85 a failed start says why its opening failed and what to do', async () => {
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
    expect(await screen.findByText(/^The opening of/)).toHaveTextContent(
      'The Storyteller ran out of time. Retry the opening to go on.',
    );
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
        return accepted({});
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
    const again = screen.getByRole('link', { name: /same start/ });
    expect(again).toHaveAttribute('href', '/stories/new');
    expect(again).toHaveTextContent(
      'Go to New story to send the same start again',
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
        accountTag={ACCOUNT_TAG}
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
