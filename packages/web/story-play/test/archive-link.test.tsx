import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { ArchiveLink } from '../src/components/archive-link';
import { server } from './server';

const STORY = '11111111-1111-4111-8111-111111111111';

function show() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <ArchiveLink storyId={STORY} ownerTag="tag" publicationId={null} />
    </QueryClientProvider>,
  );
  return client;
}

describe('archive link', () => {
  it('SPW-4 the archive link stays hidden where the routes answer 404', async () => {
    const client = show();
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(screen.queryByRole('link')).toBeNull();
  });

  it('SPW-4 the archive link appears where the archive answers', async () => {
    server.use(
      http.get('*/api/stories/:storyId/archive', () =>
        HttpResponse.json({ publicationId: STORY, edition: 1, items: [] }),
      ),
    );
    show();
    expect(
      await screen.findByRole('link', { name: 'Archive' }),
    ).toHaveAttribute('href', `/stories/${STORY}/archive`);
  });
});
