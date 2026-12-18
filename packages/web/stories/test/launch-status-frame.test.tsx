import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { LaunchStatusScreen } from '../src';
import { id, OWNER_TAG, startMockServer } from './msw';
import { renderScoped } from './render';

const server = startMockServer();

describe('LaunchStatusScreen renderFrame', () => {
  it('STW-27 names the story once the status does, without remounting the screen or reading twice', async () => {
    let reads = 0;
    server.use(
      http.get('*/api/stories/launches/:launchId', () => {
        reads += 1;
        return HttpResponse.json({
          launchId: id(9),
          storyId: id(3),
          phase: 'held',
          foundationReady: false,
          firstPublicationId: null,
          updatedAt: '2030-01-01T00:00:00.000Z',
          actions: { checkStatus: true },
        });
      }),
    );
    renderScoped(
      <LaunchStatusScreen
        launchId={id(9)}
        ownerTag={OWNER_TAG}
        renderFrame={(storyId, status) => (
          <section aria-label={`story ${storyId ?? 'unknown'}`}>
            {status}
          </section>
        )}
      />,
    );
    expect(
      screen.getByRole('region', { name: 'story unknown' }),
    ).toBeInTheDocument();
    const heading = screen.getByRole('heading', {
      name: 'Starting your story',
    });

    await screen.findByRole('region', { name: `story ${id(3)}` });
    expect(screen.getByRole('heading', { name: 'Starting your story' })).toBe(
      heading,
    );
    expect(reads).toBe(1);
  });

  describe('polling', () => {
    afterEach(() => {
      vi.useRealTimers();
    });
    const moving = (phase: string) =>
      HttpResponse.json({
        launchId: id(9),
        storyId: id(3),
        phase,
        foundationReady: false,
        firstPublicationId: null,
        updatedAt: '2030-01-01T00:00:00.000Z',
        actions: { checkStatus: true },
      });

    it('STW-26 reads a moving start at 2 s, then 5 s, then 10 s intervals, and stops at a final state', async () => {
      vi.useFakeTimers({
        toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval'],
      });
      const times: number[] = [];
      let now = 0;
      let reads = 0;
      server.use(
        http.get('*/api/stories/launches/:launchId', () => {
          reads += 1;
          times.push(now);
          return moving(reads < 12 ? 'queued' : 'ready');
        }),
      );
      renderScoped(
        <LaunchStatusScreen launchId={id(9)} ownerTag={OWNER_TAG} />,
      );
      for (let step = 0; step < 1000 && reads < 12; step += 1) {
        await vi.advanceTimersByTimeAsync(500);
        now += 500;
      }
      expect(reads).toBe(12);
      const gaps = times.slice(1).map((time, i) => time - (times[i] ?? 0));
      // The first gap is shorter only because the test's clock steps by 500 ms.
      expect(gaps.slice(1)).toEqual([
        2_000, 2_000, 2_000, 5_000, 5_000, 5_000, 5_000, 5_000, 10_000, 10_000,
      ]);
      await vi.advanceTimersByTimeAsync(60_000);
      expect(reads).toBe(12);
    });
  });
});
