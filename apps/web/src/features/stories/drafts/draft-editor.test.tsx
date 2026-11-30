import { Component, type ReactNode } from 'react';
import { http, HttpResponse, delay, type JsonBodyType } from 'msw';
import { readFileSync } from 'node:fs';
import path from 'node:path';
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
import { fixtureDraftId, makeDraft } from '@/src/test/draft-fixtures';
import { DraftEditor } from './draft-editor';

vi.mock('@/src/features/session/session-refresh', () => ({
  SessionRefresh: () => null,
}));

vi.mock('./storyteller-select', () => ({
  StorytellerSelect: ({
    value,
    onChange,
  }: {
    value: { id: string; revision: number } | null;
    onChange: (next: { id: string; revision: number } | null) => void;
  }) => (
    <button
      type="button"
      onClick={() => onChange({ id: 'chronicler', revision: 1 })}
    >
      {value ? `Selected ${value.id}` : 'Pick storyteller'}
    </button>
  ),
}));

const server = setupServer();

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
});

afterEach(() => {
  server.resetHandlers();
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

function renderEditor(draft = makeDraft(), viewerId = 'viewer-draft') {
  const { queryClient } = owner;
  queryClient.setQueryData(queryKeys.draft(viewerId, draft.id), draft);
  return {
    queryClient,
    ...render(
      <OwnerFenceContext.Provider value={owner.fence}>
      <OwnerEndBoundary>
      <QueryClientProvider client={queryClient}>
        <DraftEditor
          viewerId={viewerId}
          id={draft.id}
          initial={draft}
          preparedStarts={[]}
        />
      </QueryClientProvider>
      </OwnerEndBoundary>
      </OwnerFenceContext.Provider>,
    ),
  };
}

describe('DraftEditor RHF lifecycle', () => {
  it('saves a dirty draft and advances the revision baseline', async () => {
    const user = userEvent.setup();
    const initial = makeDraft({ revision: 1, premise: 'Original premise.' });
    const saved = makeDraft({
      revision: 2,
      premise: 'Edited premise for the gate.',
    });
    let putBody: unknown;
    server.use(
      http.put(`/api/web/v1/drafts/${fixtureDraftId}`, async ({ request }) => {
        putBody = await request.json();
        await delay(20);
        return marked(saved);
      }),
    );

    renderEditor(initial);
    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premise = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premise);
    await user.type(premise, 'Edited premise for the gate.');
    await user.click(
      screen.getByRole('button', { name: 'Continue to Storyteller' }),
    );
    await user.click(screen.getByRole('button', { name: 'Review setup' }));
    await user.click(screen.getByRole('button', { name: 'Save setup' }));

    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Setup saved/i);
    });
    expect(putBody).toMatchObject({
      expectedRevision: 1,
      premise: 'Edited premise for the gate.',
    });
    expect(
      screen.getByRole('link', { name: 'Create the opening' }),
    ).toBeInTheDocument();
  });

  it('keeps dirty values after 409 and only adopts on explicit load (negative)', async () => {
    const user = userEvent.setup();
    const initial = makeDraft({
      revision: 1,
      premise: 'Baseline premise.',
      title: 'Local title',
    });
    const serverDraft = makeDraft({
      revision: 3,
      premise: 'Server premise from other tab.',
      title: 'Server title',
    });
    server.use(
      http.put(`/api/web/v1/drafts/${fixtureDraftId}`, () =>
        marked({ error: 'conflict' }, { status: 409 }),
      ),
      http.get(`/api/web/v1/drafts/${fixtureDraftId}`, () =>
        marked(serverDraft),
      ),
    );

    renderEditor(initial);
    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premise = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premise);
    await user.type(premise, 'Conflict-local unsaved premise.');
    await user.click(
      screen.getByRole('button', { name: 'Continue to Storyteller' }),
    );
    await user.click(screen.getByRole('button', { name: 'Review setup' }));
    await user.click(screen.getByRole('button', { name: 'Save setup' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(/changed elsewhere/i);
    });
    expect(
      screen.getByText('Conflict-local unsaved premise.'),
    ).toBeInTheDocument();

    window.confirm = vi.fn(() => true);
    await user.click(screen.getByRole('button', { name: 'Load saved setup' }));
    await waitFor(() => {
      expect(
        screen.getByText('Server premise from other tab.'),
      ).toBeInTheDocument();
    });
    expect(screen.getByText('Server title')).toBeInTheDocument();
  });

  it('does not let a late save response overwrite newer keystrokes (negative)', async () => {
    const user = userEvent.setup();
    const initial = makeDraft({ revision: 1, premise: 'Start premise.' });
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    server.use(
      http.put(`/api/web/v1/drafts/${fixtureDraftId}`, async () => {
        await gate;
        return marked(
          makeDraft({ revision: 2, premise: 'Frozen save premise.' }),
        );
      }),
    );

    renderEditor(initial);
    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premise = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premise);
    await user.type(premise, 'Frozen save premise.');
    await user.click(
      screen.getByRole('button', { name: 'Continue to Storyteller' }),
    );
    await user.click(screen.getByRole('button', { name: 'Review setup' }));
    await user.click(screen.getByRole('button', { name: 'Save setup' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Saving…' })).toBeDisabled();
    });

    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premiseAgain = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premiseAgain);
    await user.type(premiseAgain, 'Typed after submit.');

    await act(async () => {
      release();
    });
    await waitFor(() => {
      expect(screen.getByRole('status')).toHaveTextContent(/Setup saved/i);
    });
    expect(
      screen.getByLabelText(
        /World, character and starting circumstances|Your prisoner/i,
      ),
    ).toHaveValue('Typed after submit.');
  });

  it('keeps dirty values and shows an error when save fetch rejects (negative)', async () => {
    const user = userEvent.setup();
    const initial = makeDraft({
      revision: 1,
      premise: 'Baseline premise.',
      title: 'Local title',
    });
    server.use(
      http.put(`/api/web/v1/drafts/${fixtureDraftId}`, () =>
        marked({ error: 'unknown' }, { status: 500 }),
      ),
    );

    renderEditor(initial);
    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premise = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premise);
    await user.type(premise, 'Unsaved after network failure.');
    await user.click(
      screen.getByRole('button', { name: 'Continue to Storyteller' }),
    );
    await user.click(screen.getByRole('button', { name: 'Review setup' }));
    await user.click(screen.getByRole('button', { name: 'Save setup' }));

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /could not be confirmed/i,
      );
    });
    expect(
      screen.getByText('Unsaved after network failure.'),
    ).toBeInTheDocument();
  });

  it('ignores background Query updates while the form is dirty (negative)', async () => {
    const user = userEvent.setup();
    const initial = makeDraft({
      revision: 1,
      premise: 'Editing this text.',
      title: 'Local',
    });
    const { queryClient } = renderEditor(initial);

    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premise = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premise);
    await user.type(premise, 'Dirty local premise.');

    act(() => {
      queryClient.setQueryData(
        queryKeys.draft('viewer-draft', fixtureDraftId),
        makeDraft({
          revision: 9,
          premise: 'Background refetch must not win.',
          title: 'Refetch title',
        }),
      );
    });

    expect(premise).toHaveValue('Dirty local premise.');
    expect(
      screen.queryByDisplayValue('Background refetch must not win.'),
    ).not.toBeInTheDocument();
  });

  it('does not start a generation when the editor opens', async () => {
    const user = userEvent.setup();
    let writes = 0;
    server.use(
      http.post(/\/api\/web\/v1\/.*/, () => {
        writes += 1;
        return new HttpResponse(null, { status: 500 });
      }),
      http.put(/\/api\/web\/v1\/.*/, () => {
        writes += 1;
        return new HttpResponse(null, { status: 500 });
      }),
    );
    const premise = `霧の港 ${'とても長い名前'.repeat(20)}`;
    renderEditor(makeDraft({ premise }));
    expect(screen.getByText(premise)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Edit setup' })).toHaveAttribute(
      'data-variant',
      'quiet',
    );
    expect(
      screen.getByRole('link', { name: 'Create the opening' }),
    ).toHaveAttribute('href', `/stories/${fixtureDraftId}/preview`);
    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    expect(screen.getByLabelText(/Story title/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(
        /World, character and starting circumstances|Your prisoner/i,
      ),
    ).toHaveValue(premise);
    expect(writes).toBe(0);
  });

  it('keeps the global button rule off shared actions and off Admin and Chamber selectors', () => {
    const css = readFileSync(
      path.join(__dirname, '../../../../app/style.css'),
      'utf8',
    );
    expect(css).toMatch(/button:not\(\.action\)/);
    expect(css).toMatch(/\.creation-actions\s*\{[^}]*flex-wrap:\s*wrap/s);
    expect(css).not.toMatch(/^button\s*,/m);
    expect(css).not.toMatch(/\.chamber\b/);
  });

  it('stale draft-save success after owner end is not accepted into the cache (negative)', async () => {
    const user = userEvent.setup();
    const initial = makeDraft({ revision: 1, premise: 'Original premise.' });
    const saved = makeDraft({ revision: 2, premise: 'Edited under old owner.' });
    const gate = deferred<void>();
    let puts = 0;
    server.use(
      http.put(`/api/web/v1/drafts/${fixtureDraftId}`, async () => {
        puts += 1;
        await gate.promise;
        return marked(saved);
      }),
    );
    vi.spyOn(console, 'error').mockImplementation(() => {});

    const { queryClient } = renderEditor(initial);
    await user.click(screen.getByRole('button', { name: 'Edit setup' }));
    await user.click(screen.getByRole('button', { name: /Back/i }));
    const premise = screen.getByLabelText(
      /World, character and starting circumstances|Your prisoner/i,
    );
    await user.clear(premise);
    await user.type(premise, 'Edited under old owner.');
    await user.click(
      screen.getByRole('button', { name: 'Continue to Storyteller' }),
    );
    await user.click(screen.getByRole('button', { name: 'Review setup' }));
    await user.click(screen.getByRole('button', { name: 'Save setup' }));
    await waitFor(() => expect(puts).toBe(1));

    act(() => owner.fence.retire());
    gate.resolve();
    await new Promise((r) => setTimeout(r, 50));

    expect(queryClient.getQueryData(queryKeys.draft('viewer-draft', fixtureDraftId))).toEqual(
      initial,
    );
    expect(puts).toBe(1);
  });
});
