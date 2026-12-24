import type { Passage } from '@offscreen/story-play/schemas';
import { onlineManager } from '@tanstack/react-query';
import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { describe, expect, it, vi } from 'vitest';
import { held, servePost } from '../../test/fixtures/api';
import { scopedQueryClient } from '../../test/fixtures/scoped-query-client';
import { renderWithQuery } from '../../test/fixtures/render';
import { API, OWNER, problem, STORY, uuid } from '../../test/fixtures/story';
import { server } from '../../test/server';
import { storyKeys } from '../story-keys';
import { Illustration } from './illustration';

const POST = 'passages/1/illustration';
const none = { state: 'none', maximum: '40000' } as const;

const show = (
  illustration: Passage['illustration'],
  { disabled = false, ownerTag = OWNER } = {},
) =>
  renderWithQuery(
    <Illustration
      storyId={STORY}
      ownerTag={ownerTag}
      passage={1}
      illustration={illustration}
      disabled={disabled}
    />,
  );

const ask = () =>
  userEvent.click(
    screen.getByRole('button', { name: 'Illustrate this passage' }),
  );
const accept = () =>
  HttpResponse.json(
    { illustrationId: uuid(9), replayed: false },
    { status: 202 },
  );

describe('Illustration', () => {
  it('SPW-45 shows nothing where the story has no illustrations', () => {
    expect(show(undefined).container).toBeEmptyDOMElement();
  });

  it('SPW-46 shows the stored image, described as that passage, at its size', () => {
    show({ state: 'shown', width: 1024, height: 768 });
    const image = screen.getByRole('img', {
      name: 'Illustration of passage 1',
    });
    expect(image).toHaveAttribute(
      'src',
      `/api/stories/${STORY}/passages/1/illustration?owner=${encodeURIComponent(OWNER)}`,
    );
    expect(image).toHaveAttribute('width', '1024');
    expect(image).toHaveAttribute('height', '768');
    expect(image).toHaveAttribute('loading', 'lazy');
  });

  it('SPW-45 hides an image that cannot be loaded, without a message', async () => {
    const { container } = show({ state: 'shown', width: 10, height: 10 });
    screen.getByRole('img').dispatchEvent(new Event('error'));
    await waitFor(() => {
      expect(container).toBeEmptyDOMElement();
    });
  });

  it('SPW-47 shows a pending illustration with nothing to press', () => {
    show({ state: 'pending' });
    expect(screen.getByText('Illustration pending')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /llustrat/ }),
    ).not.toBeInTheDocument();
  });

  it('SPW-47 shows a failed illustration with a way to ask again and no amount', () => {
    show({ state: 'failed', maximum: '40000' });
    expect(screen.getByText('Illustration unavailable')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Ask for the illustration again' }),
    ).toBeInTheDocument();
    expect(document.body).not.toHaveTextContent(/\$/);
  });

  it('SPW-47 offers none while a paid control is blocked', () => {
    show(none, { disabled: true });
    expect(
      screen.getByRole('button', { name: 'Illustrate this passage' }),
    ).toBeDisabled();
  });

  it('SPW-47 sends the maximum once, then has the story and its passages read again', async () => {
    const answer = held(accept);
    const sent = servePost(POST, answer.respond);
    const { client } = show(none);
    const keys = [
      storyKeys.story(OWNER, STORY),
      storyKeys.passages(OWNER, STORY),
    ];
    keys.forEach((key) => {
      client.setQueryData(key, 'read before');
    });
    await ask();
    await ask();
    expect(
      screen.getByRole('button', { name: 'Illustrate this passage' }),
    ).toBeDisabled();
    answer.release();
    await waitFor(() => {
      expect(
        keys.map((key) => client.getQueryState(key)?.isInvalidated),
      ).toEqual([true, true]);
    });
    expect(sent.map((call) => call.body)).toEqual([{ maximum: '40000' }]);
  });

  it('SPW-8 SPW-47 asks at once or not at all: nothing waits for the connection', async () => {
    const sent = servePost(POST, accept);
    show(none);
    onlineManager.setOnline(false);
    try {
      await ask();
      await waitFor(() => {
        expect(sent).toHaveLength(1);
      });
    } finally {
      onlineManager.setOnline(true);
    }
  });

  it.each([
    [
      'maximum_changed',
      409,
      'Something changed, so nothing was started. Ask again.',
    ],
    [
      'allowance_used_up',
      402,
      'Your sponsored allowance cannot pay for this. Nothing was started.',
    ],
    ['writing_paused', 503, 'Writing is paused for now. Nothing was started.'],
  ])(
    'SPW-7 SPW-20 SPW-34 SPW-47 words the refusal %s like a choice refusal, and offers the request again',
    async (code, status, words) => {
      server.use(http.post(`${API}/${POST}`, () => problem(status, code)));
      const { client } = show(none);
      const story = storyKeys.story(OWNER, STORY);
      client.setQueryData(story, 'read before');
      await ask();
      expect(await screen.findByText(words)).toBeInTheDocument();
      expect(screen.getByRole('alert')).toHaveTextContent(words);
      // Read again, so asking again sends what the server reports now.
      expect(client.getQueryState(story)?.isInvalidated).toBe(true);
      expect(
        screen.getByRole('button', { name: 'Illustrate this passage' }),
      ).toBeEnabled();
    },
  );

  it.each([
    ['whose connection is lost', () => HttpResponse.error(), false],
    ['that times out', accept, true],
    ['answered by a server failure', () => problem(500, 'internal'), false],
    [
      'whose outcome the server does not know',
      () => problem(503, 'outcome_unknown'),
      false,
    ],
  ])(
    'SPW-47 a request %s reads as not known, never as nothing started',
    async (_name, respond, timedOut) => {
      const sent = servePost(POST, respond);
      const { client } = show(none);
      const story = storyKeys.story(OWNER, STORY);
      client.setQueryData(story, 'read before');
      if (timedOut) {
        // The deadline of the next request has already passed.
        vi.spyOn(AbortSignal, 'timeout').mockReturnValueOnce(
          AbortSignal.abort(new DOMException('late', 'TimeoutError')),
        );
      }
      await ask();
      expect(
        await screen.findByText(
          /It is not yet known whether your request was received\./,
        ),
      ).toBeInTheDocument();
      expect(document.body).not.toHaveTextContent(
        /refused|nothing was started/i,
      );
      expect(client.getQueryState(story)?.isInvalidated).toBe(true);
      expect(sent.length).toBeLessThanOrEqual(1);
    },
  );

  it('SPW-47 says when the request could not be sent at all', async () => {
    show(none, { ownerTag: '' });
    await ask();
    expect(
      await screen.findByText(
        'The request could not be sent. Nothing was started.',
      ),
    ).toBeInTheDocument();
  });

  it('SPW-47 the request ends with the session scope it runs under', async () => {
    let sent = 0;
    server.use(
      http.post(`${API}/${POST}`, async () => {
        sent += 1;
        await new Promise(() => undefined);
        return HttpResponse.json({}, { status: 202 });
      }),
    );
    const scope = new AbortController();
    renderWithQuery(
      <Illustration
        storyId={STORY}
        ownerTag={OWNER}
        passage={1}
        illustration={none}
        disabled={false}
      />,
      scopedQueryClient(scope.signal),
    );
    await ask();
    await waitFor(() => {
      expect(sent).toBe(1);
    });
    scope.abort();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'It is not yet known whether your request was received.',
    );
  });
});
