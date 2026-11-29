import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { queryKeys } from '@/src/shared/api/query-keys';
import { makeDraft, fixtureDraftId } from '@/src/test/draft-fixtures';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  makeBoundOwner,
  makeFetchStub,
  markedResponse,
} from '@/src/test/web-owner-fixture';
import { DraftList } from './draft-list';

const viewerId = 'viewer-drafts';
const nextCursor = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
afterEach(() => {
  vi.unstubAllGlobals();
});

describe('DraftList useInfiniteQuery', () => {
  it('appends drafts from the opaque cursor page', async () => {
    const user = userEvent.setup();
    const owner = makeBoundOwner();
    const queryClient = owner.queryClient;
    const f = makeFetchStub((call) => {
      expect(call.ownerHeader).toBe(owner.capture.ref.tag);
      const url = new URL(call.url, 'http://localhost');
      expect(url.pathname).toBe('/api/web/v1/drafts');
      expect(url.searchParams.get('cursor')).toBe(nextCursor);
      return markedResponse(owner.capture.ref.tag, {
        body: {
          items: [makeDraft({ id: nextCursor, title: 'Older draft' })],
          nextCursor: null,
        },
      });
    });
    vi.stubGlobal('fetch', f.stub);
    queryClient.setQueryData(queryKeys.draftsList(viewerId), {
      pages: [
        {
          items: [makeDraft({ id: fixtureDraftId, title: 'Newest draft' })],
          nextCursor,
        },
      ],
      pageParams: [null],
    });

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <QueryClientProvider client={queryClient}>
          <DraftList viewerId={viewerId} />
        </QueryClientProvider>
      </OwnerFenceContext.Provider>,
    );

    expect(
      screen.getByRole('link', { name: 'Continue creation' }),
    ).toHaveAttribute('href', `/stories/${fixtureDraftId}`);
    expect(screen.queryByText(/Enter story/i)).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'More drafts' }));
    await waitFor(() => {
      expect(screen.getByText('Older draft')).toBeInTheDocument();
    });
    expect(screen.getByText('Newest draft')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('End of drafts.');
    expect(f.calls).toHaveLength(1);
  });
});
