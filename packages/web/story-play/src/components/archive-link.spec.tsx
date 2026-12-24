import { screen, waitFor } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { describe, expect, it } from 'vitest';
import { renderWithQuery } from '../../test/fixtures/render';
import { STORY } from '../../test/fixtures/story';
import { server } from '../../test/server';
import { ArchiveLink } from './archive-link';

const show = () =>
  renderWithQuery(<ArchiveLink storyId={STORY} ownerTag="tag" passage={1} />);

describe('archive link', () => {
  it('SPW-4 the archive link stays hidden where the routes answer 404', async () => {
    const { client } = show();
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });
    expect(screen.queryByRole('link')).not.toBeInTheDocument();
  });

  it('SPW-4 the archive link appears where the archive answers', async () => {
    server.use(
      http.get('*/api/stories/:storyId/passages/:number/library', () =>
        HttpResponse.json({ items: [] }),
      ),
    );
    show();
    expect(
      await screen.findByRole('link', { name: 'Archive' }),
    ).toHaveAttribute('href', `/stories/${STORY}/archive`);
  });
});
