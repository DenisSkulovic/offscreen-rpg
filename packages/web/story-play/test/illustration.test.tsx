import { onlineManager } from '@tanstack/react-query';
import { act, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NowScreen } from '../src/screens/now-screen';
import { PublicationScreen } from '../src/screens/publication-screen';
import type { Passage } from '@offscreen/story-play/schemas';
import {
  API,
  FakeEventSource,
  OWNER,
  passage,
  problem,
  renderWithQuery,
  STORY,
  uuid,
  view,
} from './fixtures';
import { server } from './server';

const withIllustration = (illustration: Passage['illustration']) => ({
  ...passage(1, 'The tide is out.'),
  ...(illustration && { illustration }),
});

const serve = (current: Passage) => {
  server.use(http.get(API, () => HttpResponse.json(view(current))));
};

const renderNow = () =>
  renderWithQuery(<NowScreen storyId={STORY} ownerTag={OWNER} />);

describe('Illustrations', () => {
  beforeEach(() => {
    FakeEventSource.opened = [];
    vi.stubGlobal('EventSource', FakeEventSource);
  });
  afterEach(() => {
    onlineManager.setOnline(true);
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  it('SPW-45 shows nothing where the story has no illustrations', async () => {
    serve(withIllustration(undefined));
    renderNow();
    await screen.findByText('The tide is out.');
    expect(screen.queryByText(/llustrat/)).toBeNull();
    expect(screen.queryByRole('img')).toBeNull();
  });

  it('SPW-45 SPW-46 shows a shown illustration below the text, described as that passage, at its size', async () => {
    serve(withIllustration({ state: 'shown', width: 1024, height: 768 }));
    renderNow();
    const image = await screen.findByRole('img', {
      name: 'Illustration of passage 1',
    });
    expect(image).toHaveAttribute(
      'src',
      `/api/stories/${STORY}/passages/1/illustration?owner=${encodeURIComponent(OWNER)}`,
    );
    expect(image).toHaveAttribute('width', '1024');
    expect(image).toHaveAttribute('height', '768');
    expect(image).toHaveAttribute('loading', 'lazy');
    expect(
      screen.getByText('The tide is out.').compareDocumentPosition(image) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it('SPW-45 hides an image that cannot be loaded without disturbing the passage', async () => {
    serve(withIllustration({ state: 'shown', width: 10, height: 10 }));
    renderNow();
    const image = await screen.findByRole('img');
    image.dispatchEvent(new Event('error'));
    await waitFor(() => {
      expect(screen.queryByRole('img')).toBeNull();
    });
    expect(screen.getByText('The tide is out.')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Open the door' }),
    ).toBeInTheDocument();
  });

  it('SPW-47 shows a pending illustration quietly, not as an announcement', async () => {
    serve(withIllustration({ state: 'pending' }));
    renderNow();
    const pending = await screen.findByText('Illustration pending');
    expect(pending.closest('[role="alert"], [aria-live]')).toBeNull();
    expect(screen.queryByRole('button', { name: /llustrat/ })).toBeNull();
  });

  it('SPW-47 shows a failed illustration with a way to ask again and no amount', async () => {
    serve(withIllustration({ state: 'failed', maximum: '40000' }));
    renderNow();
    expect(await screen.findByText('Illustration unavailable')).toBeVisible();
    expect(
      screen.getByRole('button', { name: 'Ask for the illustration again' }),
    ).toBeInTheDocument();
    expect(document.body.textContent).not.toMatch(/\$/);
  });

  it('SPW-45 SPW-47 offers an illustration without an amount and sends the reported maximum once, then reads the story again', async () => {
    let current = withIllustration({ state: 'none', maximum: '40000' });
    server.use(http.get(API, () => HttpResponse.json(view(current))));
    const sent: unknown[] = [];
    server.use(
      http.post(`${API}/passages/1/illustration`, async ({ request }) => {
        sent.push(await request.json());
        current = withIllustration({ state: 'pending' });
        return HttpResponse.json(
          { illustrationId: uuid(9), replayed: false },
          { status: 202 },
        );
      }),
    );
    renderNow();
    const button = await screen.findByRole('button', {
      name: 'Illustrate this passage',
    });
    expect(document.body.textContent).not.toMatch(/\$/);
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    expect(sent).toEqual([{ maximum: '40000' }]);
  });

  it('SPW-7 SPW-47 shows a refusal like a choice refusal and offers the request again', async () => {
    serve(withIllustration({ state: 'none', maximum: '40000' }));
    server.use(
      http.post(`${API}/passages/1/illustration`, () =>
        problem(409, 'maximum_changed', { maximum: '50000' }),
      ),
    );
    renderNow();
    const button = await screen.findByRole('button', {
      name: 'Illustrate this passage',
    });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(
      await screen.findByText(/Something changed, so nothing was started/),
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Illustrate this passage' }),
    ).toBeInTheDocument();
  });

  it('SPW-20 SPW-47 names an exhausted allowance for an illustration', async () => {
    serve(withIllustration({ state: 'none', maximum: '40000' }));
    server.use(
      http.post(`${API}/passages/1/illustration`, () =>
        problem(402, 'allowance_used_up'),
      ),
    );
    renderNow();
    const button = await screen.findByRole('button', {
      name: 'Illustrate this passage',
    });
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(await screen.findByText(/allowance cannot pay/)).toBeInTheDocument();
  });

  it('SPW-47 offers the request on a past passage, sends its maximum and shows it pending after reading it again', async () => {
    let past = withIllustration({ state: 'none', maximum: '40000' });
    server.use(http.get(`${API}/passages/1`, () => HttpResponse.json(past)));
    const sent: unknown[] = [];
    server.use(
      http.post(`${API}/passages/1/illustration`, async ({ request }) => {
        sent.push(await request.json());
        past = withIllustration({ state: 'pending' });
        return HttpResponse.json(
          { illustrationId: uuid(9), replayed: false },
          { status: 202 },
        );
      }),
    );
    renderWithQuery(
      <PublicationScreen storyId={STORY} ownerTag={OWNER} sequence="1" />,
    );
    const button = await screen.findByRole('button', {
      name: 'Illustrate this passage',
    });
    expect(document.body.textContent).not.toMatch(/\$/);
    await waitFor(() => expect(button).toBeEnabled());
    await userEvent.click(button);
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    expect(sent).toEqual([{ maximum: '40000' }]);
  });

  it('SPW-48 reads a past passage again while its illustration is pending, and stops once it is shown', async () => {
    // Real time keeps passing, so the screen settles; the wait between two reads is skipped.
    vi.useFakeTimers({ shouldAdvanceTime: true });
    let reads = 0;
    server.use(
      http.get(`${API}/passages/1`, () => {
        reads += 1;
        return HttpResponse.json(
          withIllustration(
            reads === 1
              ? { state: 'pending' }
              : { state: 'shown', width: 64, height: 32 },
          ),
        );
      }),
    );
    renderWithQuery(
      <PublicationScreen storyId={STORY} ownerTag={OWNER} sequence="1" />,
    );
    expect(await screen.findByText('Illustration pending')).toBeVisible();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(
      await screen.findByRole('img', { name: 'Illustration of passage 1' }),
    ).toBeInTheDocument();
    await act(() => vi.advanceTimersByTimeAsync(4000));
    expect(screen.queryByText('Illustration pending')).toBeNull();
    expect(reads).toBe(2);
  });
});
