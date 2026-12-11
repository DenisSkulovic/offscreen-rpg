import { screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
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
        userId="user"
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
});
