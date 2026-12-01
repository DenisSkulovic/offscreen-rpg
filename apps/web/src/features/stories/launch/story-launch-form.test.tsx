import { http, HttpResponse, type JsonBodyType } from 'msw';
import { setupServer } from 'msw/node';
import {
  afterAll,
  afterEach,
  beforeEach,
  beforeAll,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { StoryLaunchStatus } from '@offscreen/story-interface/story-launch';
import { OwnerFenceContext } from '@/src/shared/api/web-owner';
import {
  WEB_V1_OWNER_HEADER,
  WEB_V1_PROTOCOL_HEADER,
} from '@/src/shared/api/web-transport';
import { makeBoundOwner } from '@/src/test/web-owner-fixture';
import { StoryLaunchForm } from './story-launch-form';

const viewerId = 'viewer-launch-form';
const requestHash = 'a'.repeat(64);

const server = setupServer();

const samplePreset = {
  presetId: 'seyda-neen',
  presetRootHash: 'b'.repeat(64),
  label: 'Seyda Neen dock',
};

beforeAll(() => {
  server.listen({ onUnhandledRequest: 'error' });
});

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

beforeEach(() => {
  owner = makeBoundOwner();
});

afterEach(() => {
  server.resetHandlers();
  sessionStorage.clear();
  vi.restoreAllMocks();
});

afterAll(() => {
  server.close();
});

/** The hash the controller actually stored for this launch (exact identity match). */
function storedHash(): string {
  const raw = sessionStorage.getItem(
    `offscreen:story-launch-pointer:v1:${viewerId}`,
  );
  return raw ? (JSON.parse(raw) as { requestHash: string }).requestHash : requestHash;
}

function statusBase(
  operationId: string,
): Pick<
  StoryLaunchStatus,
  'operationId' | 'requestHash' | 'createdAt' | 'updatedAt'
> {
  const iso = new Date().toISOString();
  return {
    operationId,
    requestHash: storedHash(),
    createdAt: iso,
    updatedAt: iso,
  };
}

function pendingStatus(operationId: string): StoryLaunchStatus {
  return { ...statusBase(operationId), state: 'pending' };
}

function uncertainStatus(operationId: string): StoryLaunchStatus {
  return {
    ...statusBase(operationId),
    state: 'uncertain',
    explanation: 'The server did not confirm the launch yet.',
  };
}

function readyStatus(operationId: string, storyId: string): StoryLaunchStatus {
  return {
    ...statusBase(operationId),
    state: 'ready',
    storyId,
    sceneSequence: 1,
  };
}

vi.mock('@/src/features/session/session-refresh', () => ({
  SessionRefresh: () => null,
}));

describe('StoryLaunchForm', () => {
  it('custom one-prompt launch sends prompt source once', async () => {
    const user = userEvent.setup();
    let putCount = 0;
    let putBody: unknown;

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        putCount += 1;
        putBody = await request.json();
        const op = (putBody as { operationId: string }).operationId;
        return marked(pendingStatus(op));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    const promptText = 'A pilgrim washed ashore on the Bitter Coast.';
    await user.type(screen.getByLabelText('Story prompt'), promptText);
    await user.click(screen.getByRole('button', { name: 'Create story' }));

    await waitFor(() => {
      expect(putCount).toBe(1);
    });
    expect(putBody).toMatchObject({
      source: { kind: 'prompt', prompt: promptText },
    });
  });

  it('does not show a fake prepared section when presets are empty', () => {
    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    expect(screen.queryByText('Prepared experiences')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Play' })).toBeNull();
    expect(
      screen.getByRole('heading', { name: 'Create a story' }),
    ).toBeInTheDocument();
  });

  it('one prompt does not ask for a title, character, or review wizard', () => {
    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    expect(screen.getByLabelText('Story prompt')).toBeInTheDocument();
    expect(screen.queryByLabelText(/title/i)).toBeNull();
    expect(screen.queryByLabelText(/character/i)).toBeNull();
    expect(screen.queryByLabelText(/avatar/i)).toBeNull();
    expect(screen.queryByLabelText(/ruleset/i)).toBeNull();
    expect(screen.queryByText(/review your setup/i)).toBeNull();
    expect(screen.queryByRole('progressbar')).toBeNull();
  });

  it('preset Play with empty prompt sends exact id and root hash once', async () => {
    const user = userEvent.setup();
    let putCount = 0;
    let putBody: unknown;

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        putCount += 1;
        putBody = await request.json();
        const op = (putBody as { operationId: string }).operationId;
        return marked(pendingStatus(op));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} presets={[samplePreset]} />
      </OwnerFenceContext.Provider>,
    );
    await user.click(screen.getByRole('button', { name: 'Play' }));

    await waitFor(() => {
      expect(putCount).toBe(1);
    });
    expect(putBody).toMatchObject({
      source: {
        kind: 'preset',
        presetId: 'seyda-neen',
        presetRootHash: 'b'.repeat(64),
      },
    });
    expect(
      (putBody as { source: { customPrompt?: string } }).source.customPrompt,
    ).toBeUndefined();
  });

  it('optional preset customization adds customPrompt and hints', async () => {
    const user = userEvent.setup();
    let putBody: unknown;

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        putBody = await request.json();
        const op = (putBody as { operationId: string }).operationId;
        return marked(pendingStatus(op));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} presets={[samplePreset]} />
      </OwnerFenceContext.Provider>,
    );
    const card = screen.getByRole('listitem');
    await user.click(within(card).getByText('Customize'));
    const promptText = 'A fresh arrival on the Bitter Coast.';
    await user.type(within(card).getByLabelText('Story prompt'), promptText);
    await user.selectOptions(
      within(card).getByLabelText('World invention'),
      'source-bound',
    );
    await user.click(
      within(card).getByRole('button', { name: 'Play with customization' }),
    );

    await waitFor(() => {
      expect(putBody).toBeDefined();
    });
    expect(putBody).toMatchObject({
      source: {
        kind: 'preset',
        presetId: 'seyda-neen',
        presetRootHash: 'b'.repeat(64),
        customPrompt: promptText,
      },
      hints: { worldInvention: 'source-bound' },
    });
  });

  it('rejects empty custom prompt without PUT', async () => {
    const user = userEvent.setup();
    let putCount = 0;

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async () => {
        putCount += 1;
        return marked(pendingStatus(crypto.randomUUID()));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    await user.click(screen.getByRole('button', { name: 'Create story' }));

    await waitFor(() => {
      expect(
        screen.getByText('Enter a prompt before launching.'),
      ).toBeInTheDocument();
    });
    expect(putCount).toBe(0);
  });

  it('duplicate submit stays disabled while pending', async () => {
    const user = userEvent.setup();
    let putCount = 0;
    let resolvePut: (() => void) | undefined;
    const putDone = new Promise<void>((resolve) => {
      resolvePut = resolve;
    });

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        putCount += 1;
        const body = (await request.json()) as { operationId: string };
        await putDone;
        return marked(pendingStatus(body.operationId));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    await user.type(screen.getByLabelText('Story prompt'), 'Hold at the gate.');
    const submit = screen.getByRole('button', { name: 'Create story' });
    await user.click(submit);

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Launching…' })).toBeDisabled();
    });
    expect(screen.getByLabelText('Story prompt')).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Launching…' }));

    resolvePut?.();
    await waitFor(() => {
      expect(putCount).toBe(1);
    });
  });

  it('uncertain check status does not PUT', async () => {
    const user = userEvent.setup();
    let putCount = 0;
    let getCount = 0;

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        putCount += 1;
        const body = (await request.json()) as { operationId: string };
        return marked(uncertainStatus(body.operationId));
      }),
      http.get('/api/web/v1/stories/launch/:operationId', ({ params }) => {
        getCount += 1;
        return marked(uncertainStatus(String(params.operationId)));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    await user.type(screen.getByLabelText('Story prompt'), 'A lost pilgrim.');
    await user.click(screen.getByRole('button', { name: 'Create story' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();
    });
    expect(putCount).toBe(1);

    await user.click(screen.getByRole('button', { name: 'Check' }));

    await waitFor(() => {
      expect(getCount).toBeGreaterThanOrEqual(1);
    });
    expect(putCount).toBe(1);
  });

  it('ready is an explicit prefetch-free link; Create another clears input only after exact removal', async () => {
    const user = userEvent.setup();
    const storyId = crypto.randomUUID();
    vi.spyOn(window.location, 'assign').mockImplementation(() => {});

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        const body = (await request.json()) as { operationId: string };
        return marked(readyStatus(body.operationId, storyId));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    await user.type(screen.getByLabelText('Story prompt'), 'Meet Vivec.');
    await user.click(screen.getByRole('button', { name: 'Create story' }));

    await waitFor(() => {
      expect(
        screen.getByRole('link', { name: 'Open first scene' }),
      ).toHaveAttribute('href', `/play/${storyId}`);
    });
    // No automatic navigation and no pointer consumption before the explicit action.
    expect(window.location.assign).not.toHaveBeenCalled();
    expect(sessionStorage.length).toBe(1);
    expect(screen.getByLabelText('Story prompt')).toHaveValue('Meet Vivec.');

    await user.click(screen.getByRole('button', { name: 'Create another' }));
    expect(sessionStorage.length).toBe(0);
    expect(screen.getByLabelText('Story prompt')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Create story' })).toBeEnabled();
  });

  it('legacy 400 keeps the fixed explanation, the typed prompt and the lock', async () => {
    const user = userEvent.setup();
    let putCount = 0;
    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', () => {
        putCount += 1;
        return marked(
          { code: 'invalid', reason: 'legacy_opening_prompt_unsupported' },
          { status: 400 },
        );
      }),
      http.get('/api/web/v1/stories/launch/:operationId', () =>
        marked(null, { status: 404 }),
      ),
    );
    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    await user.type(screen.getByLabelText('Story prompt'), 'Too awkward.');
    await user.click(screen.getByRole('button', { name: 'Create story' }));
    await waitFor(() => {
      expect(screen.getByText(/Nothing was started/)).toBeInTheDocument();
    });
    expect(screen.getByLabelText('Story prompt')).toHaveValue('Too awkward.');
    expect(screen.getByLabelText('Story prompt')).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Check' })).toBeInTheDocument();
    expect(putCount).toBe(1);
    expect(sessionStorage.length).toBe(1);
  });

  it('keeps the full 24000-character input limit', () => {
    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} presets={[samplePreset]} />
      </OwnerFenceContext.Provider>,
    );
    for (const box of screen.getAllByLabelText('Story prompt', { selector: 'textarea' })) {
      expect(box).toHaveAttribute('maxlength', '24000');
    }
  });

  it('prompt is absent from session storage', async () => {
    const user = userEvent.setup();
    const secretPrompt = 'The secret kwama mine under Suran.';

    server.use(
      http.put('/api/web/v1/stories/launch/:operationId', async ({ request }) => {
        const body = (await request.json()) as { operationId: string };
        return marked(pendingStatus(body.operationId));
      }),
    );

    render(
      <OwnerFenceContext.Provider value={owner.fence}>
        <StoryLaunchForm viewerId={viewerId} />
      </OwnerFenceContext.Provider>,
    );
    await user.type(screen.getByLabelText('Story prompt'), secretPrompt);
    await user.click(screen.getByRole('button', { name: 'Create story' }));

    await waitFor(() => {
      expect(
        screen.getByRole('button', { name: 'Launching…' }),
      ).toBeInTheDocument();
    });
    expect(JSON.stringify(sessionStorage)).not.toContain(secretPrompt);
  });
});
