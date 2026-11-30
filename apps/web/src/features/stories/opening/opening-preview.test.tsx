import { Component, type ReactNode } from 'react';
import { http, HttpResponse, delay, type JsonBodyType } from 'msw';
import { setupServer } from 'msw/node';
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClientProvider } from '@tanstack/react-query';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
} from '@/src/shared/api/web-transport';
import { deferred, makeBoundOwner } from '@/src/test/web-owner-fixture';
import { queryKeys } from '@/src/shared/api/query-keys';
import {
  saveStartEnvelope,
  type FrozenStartEnvelope,
} from '@/src/shared/api/start-intent-store';
import { makeDraft, fixtureDraftId } from '@/src/test/draft-fixtures';
import {
  fixtureCandidateId,
  fixtureStartStoryId,
  makeOpeningPreview,
} from '@/src/test/opening-fixtures';
import { makeStorySnapshot } from '@/src/test/story-fixtures';
import { OpeningPreviewPanel } from './opening-preview';

vi.mock('@/src/features/session/session-refresh', () => ({
  SessionRefresh: () => null,
}));

const server = setupServer();
const viewerId = 'viewer-opening';

// Explicit owner per test (capture-first); QueryClient is fence-associated.
let owner = makeBoundOwner();

/** Marked, owner-tagged guarded response (never a blanket fetch wrapper). */
function marked(body: JsonBodyType, init: { status?: number } = {}) {
  return HttpResponse.json(body, {
    ...init,
    headers: {
      [WEB_V1_PROTOCOL_HEADER]: '1',
      [WEB_V1_OWNER_HEADER]: owner.capture.ref.tag,
    },
  });
}

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

beforeEach(() => {
  owner = makeBoundOwner();
  sessionStorage.clear();
  window.history.replaceState(null, '', `/stories/${fixtureDraftId}/preview`);
});

afterEach(() => {
  server.resetHandlers();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

afterAll(() => {
  server.close();
});

/** The keyed provider remounts on owner end in production; here contain the render throw. */
class OwnerEndBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  override state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  override render() {
    return this.state.failed ? null : this.props.children;
  }
}

function renderPreview(preview = makeOpeningPreview(), draft = makeDraft()) {
  const { queryClient } = owner;
  queryClient.setQueryData(queryKeys.draftOpening(viewerId, draft.id), preview);
  return {
    queryClient,
    ...render(
      <OwnerFenceContext.Provider value={owner.fence}>
      <OwnerEndBoundary>
      <QueryClientProvider client={queryClient}>
        <OpeningPreviewPanel
          viewerId={viewerId}
          draft={draft}
          initial={preview}
          mechanicalContent={[]}
        />
      </QueryClientProvider>
      </OwnerEndBoundary>
      </OwnerFenceContext.Provider>,
    ),
  };
}

function frozenStart(
  overrides: Partial<FrozenStartEnvelope> = {},
): FrozenStartEnvelope {
  return {
    version: 1,
    kind: 'start',
    viewerId,
    draftId: fixtureDraftId,
    storyId: fixtureStartStoryId,
    candidateId: fixtureCandidateId,
    expectedDraftRevision: 1,
    campaign: {
      mechanics: false,
      locked: false,
      pace: { kind: 'rate', fictionalSeconds: 1, realSeconds: 1 },
    },
    createdAt: Date.now(),
    ...overrides,
  };
}

describe('OpeningPreviewPanel Start recovery', () => {
  it('starts with a frozen campaign body and navigates on success', async () => {
    const user = userEvent.setup();
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => undefined);
    let putBody: unknown;
    server.use(
      http.put(`/api/web/v1/stories/:storyId/start`, async ({ request }) => {
        putBody = await request.json();
        return marked(makeStorySnapshot());
      }),
    );

    renderPreview();
    await user.click(screen.getByRole('checkbox'));
    await user.selectOptions(screen.getByLabelText(/Game speed/i), 'fast');
    await user.click(screen.getByRole('button', { name: 'Start story' }));

    await waitFor(() => {
      expect(putBody).toMatchObject({
        candidateId: fixtureCandidateId,
        expectedDraftRevision: 1,
        campaign: {
          mechanics: false,
          locked: true,
          pace: { kind: 'rate', fictionalSeconds: 10, realSeconds: 1 },
        },
      });
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalled();
    });
  });

  it('GET-first remount recovers a committed story without auto Start PUT (negative)', async () => {
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => undefined);
    let puts = 0;
    let gets = 0;
    saveStartEnvelope(owner.capture, frozenStart());
    window.history.replaceState(
      null,
      '',
      `/stories/${fixtureDraftId}/preview?story=${fixtureStartStoryId}`,
    );
    server.use(
      http.get(`/api/web/v1/stories/${fixtureStartStoryId}`, () => {
        gets += 1;
        return marked(
          makeStorySnapshot({ id: fixtureStartStoryId }),
        );
      }),
      http.put(`/api/web/v1/stories/${fixtureStartStoryId}/start`, () => {
        puts += 1;
        return marked(
          makeStorySnapshot({ id: fixtureStartStoryId }),
        );
      }),
    );

    renderPreview();
    await waitFor(() => {
      expect(gets).toBeGreaterThan(0);
    });
    await waitFor(() => {
      expect(assign).toHaveBeenCalledWith(`/play/${fixtureStartStoryId}`);
    });
    expect(puts).toBe(0);
  });

  it('keeps the frozen Start body when pace changes after uncertain ACK (negative)', async () => {
    const user = userEvent.setup();
    const putBodies: unknown[] = [];
    server.use(
      http.put(`/api/web/v1/stories/:storyId/start`, async ({ request }) => {
        putBodies.push(await request.json());
        await delay(20);
        // Marked 500: ACK unknown to the client, owner stays active.
        return marked({ error: 'unknown' }, { status: 500 });
      }),
    );

    renderPreview();
    await user.selectOptions(screen.getByLabelText(/Game speed/i), 'fast');
    await user.click(screen.getByRole('button', { name: 'Start story' }));
    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Retry the same Start' }),
      ).toBeInTheDocument();
    });
    expect(putBodies).toHaveLength(1);

    await user.click(
      screen.getByRole('button', { name: 'Retry the same Start' }),
    );
    await waitFor(() => {
      expect(putBodies).toHaveLength(2);
    });
    expect(putBodies[0]).toEqual(putBodies[1]);
    expect(putBodies[0]).toMatchObject({
      campaign: {
        pace: { kind: 'rate', fictionalSeconds: 10, realSeconds: 1 },
      },
    });
  });

  it('blocks retry when session capture is missing for a story anchor (negative)', async () => {
    window.history.replaceState(
      null,
      '',
      `/stories/${fixtureDraftId}/preview?story=${fixtureStartStoryId}`,
    );
    server.use(
      http.get(`/api/web/v1/stories/${fixtureStartStoryId}`, () =>
        marked({ error: 'missing' }, { status: 404 }),
      ),
    );

    renderPreview();
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(
        /no recoverable Start body/i,
      );
    });
    expect(
      screen.queryByRole('button', { name: 'Retry the same Start' }),
    ).not.toBeInTheDocument();
  });

  it('does not PUT generation on mount while a pending opening refreshes (negative)', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pending = makeOpeningPreview({ state: 'pending' });
    let puts = 0;
    let gets = 0;
    server.use(
      http.put(`/api/web/v1/drafts/${fixtureDraftId}/openings/:id`, () => {
        puts += 1;
        return marked(pending, { status: 202 });
      }),
      http.get(`/api/web/v1/drafts/${fixtureDraftId}/openings/latest`, () => {
        gets += 1;
        return marked({ preview: pending });
      }),
    );

    try {
      const { queryClient } = owner;
      render(
        <OwnerFenceContext.Provider value={owner.fence}>
      <OwnerEndBoundary>
      <QueryClientProvider client={queryClient}>
          <OpeningPreviewPanel
            viewerId={viewerId}
            draft={makeDraft()}
            initial={pending}
            mechanicalContent={[]}
          />
        </QueryClientProvider>
      </OwnerEndBoundary>
      </OwnerFenceContext.Provider>,
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(4500);
      });
      expect(puts).toBe(0);
      expect(gets).toBeGreaterThan(0);
      expect(screen.getByText(/Opening queued/i)).toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('stale Start success after owner end is not accepted and keeps the envelope (negative)', async () => {
    const user = userEvent.setup();
    const assign = vi
      .spyOn(window.location, 'assign')
      .mockImplementation(() => undefined);
    const gate = deferred<void>();
    let puts = 0;
    server.use(
      http.put(`/api/web/v1/stories/:storyId/start`, async () => {
        puts += 1;
        await gate.promise;
        return marked(makeStorySnapshot());
      }),
    );

    vi.spyOn(console, 'error').mockImplementation(() => {});
    renderPreview();
    await user.click(screen.getByRole('button', { name: 'Start story' }));
    await waitFor(() => expect(puts).toBe(1));
    expect(sessionStorage.length).toBe(1);
    const before = JSON.stringify(Object.entries(sessionStorage));

    act(() => owner.fence.retire());
    gate.resolve();
    await new Promise((r) => setTimeout(r, 50));

    expect(assign).not.toHaveBeenCalled();
    expect(puts).toBe(1);
    expect(JSON.stringify(Object.entries(sessionStorage))).toBe(before);
    expect(before).not.toMatch(/v1\.player/);
  });
});
