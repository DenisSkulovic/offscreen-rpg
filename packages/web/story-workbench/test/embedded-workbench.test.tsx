import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmbeddedWorkbench } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const OTHER_STORY = id(9);
const LATEST = id(2);
const OLDER = id(4);

const PUBLICATION = id(50);

const attempt = () => screen.getByRole('combobox', { name: 'Attempt' });
// OLDER is the story's first attempt.
async function pickOlder() {
  await userEvent.click(attempt());
  await userEvent.click(
    await screen.findByRole('option', { name: /attempt 1 ·/ }),
  );
}

const entry = (attemptId: string, attemptOrdinal: number) => ({
  admissionId: id(100 + attemptOrdinal),
  purpose: 'opening',
  attemptId,
  attemptOrdinal,
  status: 'published',
  publicationSequence: null,
});

const manifest = (storyId: string, attemptId: string) => ({
  storyId,
  phase: 'completed',
  revision: 'r1',
  cursor: 'c0',
  selected: {
    ...entry(attemptId, attemptId === LATEST ? 2 : 1),
    // Only the latest attempt made the publication.
    publicationSequence: attemptId === LATEST ? 2 : null,
    publicationId: attemptId === LATEST ? PUBLICATION : null,
    startState: null,
    heldReason: null,
    failureCode: null,
  },
  attempts: [entry(LATEST, 2), entry(OLDER, 1)],
  attemptsTruncated: false,
  sections: {
    steps: { state: 'available', count: 1 },
    effects: { state: 'unavailable', coverage: 'not recorded' },
  },
  context: {
    state: 'available',
    configurationRevision: 2,
    baseSequence: 0,
    chosenOptionOrdinal: 0,
    profile: {
      profileId: '00000000-0000-4000-8000-0000000000a1',
      revisionId: '00000000-0000-4000-8000-0000000000a2',
      revision: 3,
      name: 'Plain teller',
    },
    skills: [],
    skillsTruncated: false,
    references: [],
  },
});

const page = (stepId: string) => ({
  steps: [
    {
      ordinal: 1,
      stepId,
      logicalAttemptId: 'l',
      turnId: 't',
      parentEffectKey: null,
      status: 'answer',
      reason: null,
      createdAt: '2026-12-07T00:00:00.000Z',
      dispatchedAt: null,
      terminalAt: null,
    },
  ],
  effects: [],
  cursor: 'c1',
  more: false,
});

class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  static open = () => FakeEventSource.opened.filter((one) => !one.closed);
  closed = false;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  close() {
    this.closed = true;
  }
  send(frame: object) {
    act(() => {
      this.dispatchEvent(
        new MessageEvent('message', { data: JSON.stringify(frame) }),
      );
    });
  }
  ready() {
    this.send({
      type: 'ready',
      protocol: 1,
      tier: 'dev',
      owner: OWNER_TAG,
      storyId: STORY,
    });
  }
  fail() {
    act(() => {
      this.dispatchEvent(new Event('error'));
    });
  }
}

/** The one stream the panels hold open. */
function openStream(): FakeEventSource {
  const [stream] = FakeEventSource.open();
  if (!stream) {
    throw new Error('No stream is open');
  }
  return stream;
}

/** What the fake API answers; a test changes it between reads. */
let api: {
  status: number;
  stepId: string;
  changesStatus: number;
  usageStatus: number;
  usageUnavailable: 'corrupt' | 'not-recorded' | null;
  noAttempt: boolean;
  transport: 'scripted' | 'live';
  emptySteps: boolean;
  eventsStatus: number;
  allowance: object | null;
  edgeRows: boolean;
  effects: boolean;
  changesCorrupt: boolean;
};
const usagePage = (attemptId: string, after: string | null) => ({
  state: 'available',
  attemptId,
  observedAt: '2026-12-09T00:00:00.000Z',
  transport: api.transport,
  closedToNew: attemptId === OLDER,
  disposition: 'settled',
  held: false,
  capMicrousd: '5000000',
  bookedUsd: attemptId === OLDER ? '0.123456789' : '0.5',
  settledMicrousd: '500000',
  pendingMicrousd: '0',
  unreservedMicrousd: '4500000',
  holdMicrousd: '0',
  attemptCount: 2,
  states: {
    reserved: 0,
    dispatch_committed: 0,
    uncertain: 0,
    settled: 1,
    released: 1,
  },
  inputTokens: { measured: 0, known: 1, unknown: 0, notFinal: 1 },
  outputTokens: { measured: 7, known: 0, unknown: 1, notFinal: 1 },
  allowance: api.allowance ?? {
    status: 'limit',
    limitMicrousd: '12345678901234567890',
  },
  rows: [
    ...(api.edgeRows
      ? [
          {
            usageOrdinal: 7,
            step: null,
            state: 'released',
            disposition: 'definitelyUnsent',
            held: false,
            reservedMicrousd: '1000',
            actualUsd: null,
            final: null,
          },
          {
            usageOrdinal: 8,
            step: null,
            state: 'uncertain',
            disposition: 'uncertain',
            held: false,
            reservedMicrousd: '1000',
            actualUsd: null,
            final: null,
          },
        ]
      : []),
    {
      usageOrdinal: after === null ? 1 : 2,
      step:
        after === null
          ? { stepId: id(800), logicalAttemptId: 'logical-1', ordinal: 1 }
          : null,
      state: 'settled',
      disposition: 'settled',
      held: false,
      reservedMicrousd: '1500000',
      actualUsd: '0.5',
      final: { source: 'runtime', inputTokens: 0, outputTokens: null },
    },
  ],
  nextCursor: after === null ? 'more' : null,
});
const change = (n: number, path: string) => ({
  documentId: id(600 + n),
  kind: 'added',
  before: null,
  after: { versionId: id(700 + n), path },
  role: n === 1 ? 'passage' : 'supporting',
});
const changesPage = (after: string | null) =>
  after === null
    ? {
        state: 'available',
        publicationId: PUBLICATION,
        sequence: 2,
        baseEdition: 1,
        edition: 2,
        provenance: 'generated',
        changes: [change(1, 'story/<b>one</b>.md')],
        nextCursor: 'more',
      }
    : {
        state: 'available',
        publicationId: PUBLICATION,
        sequence: 2,
        baseEdition: 1,
        edition: 2,
        provenance: 'generated',
        changes: [change(2, 'notes/two.md')],
        nextCursor: null,
      };
let requests: string[];
/** Held answers: a test releases them to deliver a response late. */
let holds: {
  manifest: Map<string, Promise<void>>;
  changes: Promise<void> | null;
  usage: Promise<void> | null;
};

const refuse = () =>
  HttpResponse.json(
    { status: api.status, code: 'nope' },
    { status: api.status },
  );

beforeEach(() => {
  api = {
    status: 200,
    stepId: 'step-one',
    changesStatus: 200,
    usageStatus: 200,
    usageUnavailable: null,
    noAttempt: false,
    transport: 'live',
    emptySteps: false,
    eventsStatus: 200,
    allowance: null,
    edgeRows: false,
    effects: false,
    changesCorrupt: false,
  };
  holds = { manifest: new Map(), changes: null, usage: null };
  requests = [];
  FakeEventSource.opened = [];
  vi.stubGlobal('EventSource', FakeEventSource);
  server.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
  server.use(
    http.get(
      '*/api/dev/stories/:story/workbench',
      async ({ params, request }) => {
        const attempt = new URL(request.url).searchParams.get('attempt');
        await holds.manifest.get(attempt ?? LATEST);
        if (api.status !== 200) {
          return refuse();
        }
        const body = manifest(String(params.story), attempt ?? LATEST);
        return HttpResponse.json(
          api.noAttempt ? { ...body, selected: null, attempts: [] } : body,
        );
      },
    ),
    http.get(
      '*/api/dev/stories/:story/publications/:publication/changes',
      async ({ params, request }) => {
        await holds.changes;
        if (api.changesStatus !== 200 || params.publication !== PUBLICATION) {
          return HttpResponse.json(
            { status: api.changesStatus, code: 'nope' },
            { status: api.changesStatus === 200 ? 404 : api.changesStatus },
          );
        }
        if (api.changesCorrupt) {
          return HttpResponse.json({
            state: 'unavailable',
            publicationId: PUBLICATION,
            coverage: 'corrupt',
          });
        }
        return HttpResponse.json(
          changesPage(new URL(request.url).searchParams.get('after')),
        );
      },
    ),
    http.get(
      '*/api/dev/stories/:story/attempts/:attempt/usage',
      async ({ params, request }) => {
        await holds.usage;
        if (api.usageStatus !== 200) {
          return HttpResponse.json(
            { status: api.usageStatus, code: 'nope' },
            { status: api.usageStatus },
          );
        }
        if (api.usageUnavailable) {
          return HttpResponse.json({
            state: 'unavailable',
            attemptId: String(params.attempt),
            coverage: api.usageUnavailable,
          });
        }
        return HttpResponse.json(
          usagePage(
            String(params.attempt),
            new URL(request.url).searchParams.get('after'),
          ),
        );
      },
    ),
    http.get(
      '*/api/dev/stories/:story/attempts/:attempt/events',
      ({ params }) => {
        if (api.status !== 200) {
          return refuse();
        }
        if (api.eventsStatus !== 200) {
          return HttpResponse.json(
            { status: api.eventsStatus, code: 'nope' },
            { status: api.eventsStatus },
          );
        }
        const suffix = params.attempt === OLDER ? '-older' : '';
        const story = params.story === OTHER_STORY ? 'other-' : '';
        const body = page(`${story}${api.stepId}${suffix}`);
        const withEffects = api.effects
          ? {
              ...body,
              effects: [
                {
                  ordinal: 3,
                  effectKey: 'k',
                  toolName: 'lookup',
                  toolVersion: '2',
                  status: 'ok',
                  receiptRef: 'rcpt-9',
                  createdAt: '2026-12-07T00:00:00.000Z',
                  updatedAt: '2026-12-07T00:01:00.000Z',
                },
              ],
            }
          : body;
        return HttpResponse.json(
          api.emptySteps ? { ...withEffects, steps: [] } : withEffects,
        );
      },
    ),
  );
});

afterEach(() => {
  server.events.removeAllListeners();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.localStorage.clear();
  window.happyDOM.setViewport({ width: 1024 });
});

declare global {
  interface Window {
    happyDOM: { setViewport(viewport: { width: number }): void };
  }
}

/** Stands in for the player: its count is lost if it is ever remounted. */
function Player() {
  const [count, setCount] = useState(0);
  return (
    <>
      <h1>The story</h1>
      <button
        type="button"
        onClick={() => {
          setCount(count + 1);
        }}
      >
        turns {count}
      </button>
    </>
  );
}

function open(storyId: string | undefined) {
  const client = new QueryClient();
  const view = (story: string | undefined) => (
    <QueryClientProvider client={client}>
      <EmbeddedWorkbench storyId={story} ownerTag={OWNER_TAG}>
        <Player />
      </EmbeddedWorkbench>
    </QueryClientProvider>
  );
  const { rerender } = render(view(storyId));
  return {
    client,
    show: (story: string | undefined) => {
      rerender(view(story));
    },
  };
}

const click = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const cached = (client: QueryClient) => client.getQueryCache().getAll().length;
const row = (text: string | RegExp = /step-one/) => screen.findByText(text);
const noRow = () =>
  expect(screen.queryByText(/step-one/)).not.toBeInTheDocument();

describe('EmbeddedWorkbench', () => {
  it('SWB-4 keeps the center mounted and inspects nothing until a panel opens', async () => {
    const { show } = open(undefined);
    await click('turns 0');
    expect(
      screen.queryByRole('button', { name: 'Agent execution' }),
    ).not.toBeInTheDocument();

    show(STORY);
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(requests).toEqual([]);
    expect(FakeEventSource.opened).toHaveLength(0);

    await click('Documents');
    expect(
      await screen.findByText('Committed publication changes'),
    ).toBeVisible();
    await click('Agent execution');
    expect(await row()).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('SWB-14 lists the selected publication changes as plain text and pages on request', async () => {
    open(STORY);
    expect(requests.filter((one) => one.includes('changes'))).toEqual([]);
    await click('Documents');
    // Literal text: the path is not markup.
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(screen.getByText(/Added \(passage\)/)).toBeVisible();
    expect(screen.getByText(new RegExp(id(701)))).toBeVisible();
    expect(screen.getByText(/^Diffs: unavailable/)).toBeVisible();
    await click('Load more changes');
    expect(await screen.findByText(/notes\/two\.md/)).toBeVisible();
    expect(screen.getByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Load more changes' }),
    ).not.toBeInTheDocument();
    expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('SWB-12 asks for no changes of an attempt without a publication', async () => {
    open(STORY);
    await click('Documents');
    await click('Agent execution');
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    await pickOlder();
    expect(
      await screen.findByText(/no publication: not applicable/),
    ).toBeVisible();
    expect(
      screen.queryByText(/story\/<b>one<\/b>\.md/),
    ).not.toBeInTheDocument();
  });

  it('SWB-16 offers a retry after a failed changes read and hides old pages', async () => {
    api.changesStatus = 500;
    open(STORY);
    await click('Documents');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      /could not be read/,
    );
    api.changesStatus = 200;
    await click('Try again');
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
  });

  it('SWB-12 SWB-16 says the manifest is loading, never "not applicable", until it has been read', async () => {
    let release!: () => void;
    holds.manifest.set(
      LATEST,
      new Promise<void>((resolve) => (release = resolve)),
    );
    open(STORY);
    await click('Documents');
    expect(
      await screen.findByText('Loading the inspection manifest.'),
    ).toBeVisible();
    expect(screen.queryByText(/not applicable/)).not.toBeInTheDocument();
    release();
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(
      screen.queryByText('Loading the inspection manifest.'),
    ).not.toBeInTheDocument();
  });

  it('SWB-16 offers a retry when the manifest cannot be read, and shows no publication verdict', async () => {
    api.status = 500;
    open(STORY);
    await click('Documents');
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The inspection manifest could not be read.',
    );
    expect(screen.queryByText(/not applicable/)).not.toBeInTheDocument();
    api.status = 200;
    await click('Try again');
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('SWB-5 ignores a late answer for a publication after the selection changed', async () => {
    let releaseChanges!: () => void;
    holds.changes = new Promise<void>((resolve) => (releaseChanges = resolve));
    let releaseManifest!: () => void;
    open(STORY);
    await click('Documents');
    await click('Agent execution');
    await row();
    // The changes of the latest attempt are still in flight.
    expect(screen.getByText('Loading committed changes.')).toBeVisible();
    holds.manifest.set(
      OLDER,
      new Promise<void>((resolve) => (releaseManifest = resolve)),
    );
    await pickOlder();
    // The next manifest is also late: the panel says so instead of showing the old list.
    expect(
      await screen.findByText('Loading the inspection manifest.'),
    ).toBeVisible();
    releaseChanges();
    releaseManifest();
    expect(
      await screen.findByText(/no publication: not applicable/),
    ).toBeVisible();
    expect(
      screen.queryByText(/story\/<b>one<\/b>\.md/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('Loading committed changes.')).toBeNull();
  });

  it('SWB-2 removes the panels when the changes read is concealed', async () => {
    api.changesStatus = 404;
    open(STORY);
    await click('Documents');
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Documents' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'turns 0' })).toBeVisible();
  });

  describe('Usage tab', () => {
    const openUsage = async () => {
      open(STORY);
      await click('Agent execution');
      await row();
      await userEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    };

    it('SWB-13 SWB-23 reads nothing until the tab is active, then shows exact labelled facts', async () => {
      open(STORY);
      await click('Agent execution');
      await row();
      expect(requests.filter((one) => one.includes('usage'))).toEqual([]);
      await userEvent.click(screen.getByRole('tab', { name: 'Usage' }));
      expect(await screen.findByText(/Booked subtotal: \$0\.5 /)).toBeVisible();
      expect(screen.getByText(/Live run: provider expense/)).toBeVisible();
      expect(screen.getByText(/Task cap: \$5\.00/)).toBeVisible();
      // Exact digits beyond float precision.
      expect(
        screen.getByText(/\(limit, not remaining\): \$12345678901234\.56789/),
      ).toBeVisible();
      expect(screen.getByText('Diagnostic budget: not recorded')).toBeVisible();
      // Zero is shown only because it was measured; the rest is partial or unknown.
      expect(
        screen.getByText(/Input tokens: 0 measured in 1 dispatches \(partial/),
      ).toBeVisible();
      expect(
        screen.getByText(/Output tokens: unknown \(nothing measured\)/),
      ).toBeVisible();
      expect(screen.getByText(/step 1 \(logical-1\)/)).toBeVisible();
      await click('Load more');
      expect(await screen.findByText(/no step recorded/)).toBeVisible();
      expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
    });

    it('SWB-13 shows the selected historical attempt exactly and labels scripted amounts', async () => {
      api.transport = 'scripted';
      await openUsage();
      await pickOlder();
      expect(
        await screen.findByText(/Booked subtotal: \$0\.123456789 /),
      ).toBeVisible();
      expect(screen.getByText(/amounts are synthetic/)).toBeVisible();
      expect(screen.getByText(/closed to new dispatches/)).toBeVisible();
    });

    it('SWB-5 does not show a late answer after the selection changed', async () => {
      let release!: () => void;
      holds.usage = new Promise<void>((resolve) => (release = resolve));
      await openUsage();
      expect(await screen.findByText('Loading the expense.')).toBeVisible();
      await pickOlder();
      release();
      expect(
        await screen.findByText(/Booked subtotal: \$0\.123456789 /),
      ).toBeVisible();
      expect(screen.queryByText(/Booked subtotal: \$0\.5 /)).toBeNull();
    });

    it('SWB-5 shows nothing of a story after the owner changes', async () => {
      const { show } = open(STORY);
      await click('Agent execution');
      await userEvent.click(await screen.findByRole('tab', { name: 'Usage' }));
      expect(await screen.findByText(/Booked subtotal/)).toBeVisible();
      show(OTHER_STORY);
      expect(screen.queryByText(/Booked subtotal/)).toBeNull();
    });

    it('SWB-16 offers a retry after a failure and hides old rows', async () => {
      api.usageStatus = 500;
      await openUsage();
      expect(await screen.findByRole('alert')).toHaveTextContent(
        'The expense could not be read.',
      );
      expect(screen.queryByText(/Booked subtotal/)).toBeNull();
      api.usageStatus = 200;
      await click('Try again');
      expect(await screen.findByText(/Booked subtotal/)).toBeVisible();
    });

    it('SWB-12 reads nothing and says not applicable when no attempt is selected', async () => {
      api.noAttempt = true;
      open(STORY);
      await click('Agent execution');
      await userEvent.click(await screen.findByRole('tab', { name: 'Usage' }));
      expect(
        await screen.findByText(
          /No attempt is selected: expense not applicable/,
        ),
      ).toBeVisible();
      expect(requests.filter((one) => one.includes('usage'))).toEqual([]);
    });

    it.each([
      ['corrupt', /corrupt record \(not zero\)/],
      ['not-recorded', /No expense was recorded for this attempt/],
    ] as const)(
      'SWB-12 says %s distinctly, never zero',
      async (coverage, text) => {
        api.usageUnavailable = coverage;
        await openUsage();
        expect(await screen.findByText(text)).toBeVisible();
        expect(screen.queryByText(/Booked subtotal/)).toBeNull();
      },
    );

    it.each([
      [
        { status: 'corrupt' },
        /\(limit, not remaining\): unavailable: corrupt record/,
      ],
      [{ status: 'not-recorded' }, /\(limit, not remaining\): not recorded/],
    ] as const)(
      'SWB-12 names an allowance that is not a limit, never zero (%j)',
      async (allowance, text) => {
        api.allowance = allowance;
        await openUsage();
        expect(await screen.findByText(text)).toBeVisible();
      },
    );

    it('SWB-12 SWB-13 says nothing was booked for a released dispatch and names an unresolved charge', async () => {
      api.edgeRows = true;
      await openUsage();
      expect(
        await screen.findByText(/Dispatch 7 .*nothing booked/),
      ).toBeVisible();
      expect(
        screen.getByText(/Dispatch 8 .*charge unknown \(unresolved\)/),
      ).toBeVisible();
      expect(screen.getAllByText(/not finalized/)).toHaveLength(2);
    });

    it('SWB-9 re-reads the expense when a poll succeeds without a stream', async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      await openUsage();
      expect(await screen.findByText(/Live run/)).toBeVisible();
      api.transport = 'scripted';
      await act(() => vi.advanceTimersByTimeAsync(15_500));
      expect(await screen.findByText(/amounts are synthetic/)).toBeVisible();
    });

    it('SWB-2 removes the panels when the expense read is concealed', async () => {
      api.usageStatus = 404;
      await openUsage();
      await waitFor(() => {
        expect(
          screen.queryByRole('button', { name: 'Agent execution' }),
        ).not.toBeInTheDocument();
      });
    });
  });

  it('SWB-23 closes the stream and forgets what was read when both panels close', async () => {
    const { client } = open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    await click('Agent execution');
    noRow();
    expect(FakeEventSource.open()).toHaveLength(0);
    await waitFor(() => {
      expect(cached(client)).toBe(0);
    });
  });

  it('SWB-2 removes panels and data on a refusal and leaves the center alone', async () => {
    const { client } = open(STORY);
    await click('turns 0');
    await click('Documents');
    await click('Agent execution');
    expect(await row()).toBeVisible();

    api.status = 404;
    openStream().fail();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Agent execution' }),
      ).not.toBeInTheDocument();
    });
    noRow();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(0);
    await waitFor(() => {
      expect(cached(client)).toBe(0);
    });
  });

  it('SWB-5 drops the previous story when the story changes', async () => {
    const { client, show } = open(STORY);
    await click('Agent execution');
    expect(await row(/\. step-one/)).toBeVisible();
    show(OTHER_STORY);
    expect(screen.queryByText(/\. step-one/)).not.toBeInTheDocument();
    expect(await row(/other-step-one/)).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(openStream().url).toContain(OTHER_STORY);
    await waitFor(() => {
      expect(
        client
          .getQueryCache()
          .getAll()
          .filter((query) => query.queryKey[2] === STORY),
      ).toHaveLength(0);
    });
  });

  it('SWB-8 hides everything after a lost stream until a re-read succeeds', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    openStream().ready();

    api.status = 500;
    openStream().fail();
    noRow();
    expect(await screen.findByRole('alert')).toBeVisible();
    noRow();

    api.status = 200;
    await click('Try again');
    expect(await row()).toBeVisible();
  });

  it('SWB-6 keeps a picked attempt when updates arrive', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    await pickOlder();
    expect(await row(/step-one-older/)).toBeVisible();

    const stream = openStream();
    stream.ready();
    api.stepId = 'changed';
    stream.send({ type: 'changed' });
    expect(await row(/changed-older/)).toBeVisible();
    expect(attempt()).toHaveTextContent('attempt 1 ·');
  });

  it('SWB-9 re-reads on a heartbeat when the hint for a changed row was lost', async () => {
    const { client } = open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    await pickOlder();
    expect(await row(/step-one-older/)).toBeVisible();
    const stream = openStream();
    stream.ready();
    expect(await screen.findByText(/Live: live/)).toBeVisible();
    await waitFor(() => {
      expect(client.isFetching()).toBe(0);
    });

    // Same step ordinal, and no `changed` or `timeline` frame announces it.
    api.stepId = 'rewritten';
    stream.send({ type: 'heartbeat' });

    expect(await row(/rewritten-older/)).toBeVisible();
    expect(attempt()).toHaveTextContent('attempt 1 ·');
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('SWB-9 polls without a stream and re-reads rows that changed in place', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(STORY);
    act(() => {
      screen.getByRole('button', { name: 'Agent execution' }).click();
    });
    expect(await row()).toBeVisible();
    // The manifest is identical; only the row differs.
    api.stepId = 'rewritten';
    await act(() => vi.advanceTimersByTimeAsync(15_500));
    expect(await row(/rewritten/)).toBeVisible();
  });

  it('SWB-8 treats a silent stream as lost, and a heartbeat keeps it alive', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(STORY);
    act(() => {
      screen.getByRole('button', { name: 'Agent execution' }).click();
    });
    const stream = openStream();
    stream.ready();
    expect(await row()).toBeVisible();

    await act(() => vi.advanceTimersByTimeAsync(20_000));
    stream.send({ type: 'heartbeat' });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(screen.getByText(/Live: live/)).toBeVisible();

    await act(() => vi.advanceTimersByTimeAsync(11_000));
    expect(await screen.findByText(/Live: unavailable/)).toBeVisible();
    expect(stream.closed).toBe(false);
    stream.send({ type: 'heartbeat' });
    expect(await screen.findByText(/Live: live/)).toBeVisible();
  });

  it('SWB-17 resizes the side panels with the keyboard around the same center', async () => {
    // happy-dom does no layout, and the panel group waits for a non-zero width.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
    open(STORY);
    await click('turns 0');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    await click('Documents');
    await click('Agent execution');

    const documents = screen.getByRole('separator', {
      name: 'Resize documents panel',
    });
    expect(documents).toHaveAttribute('aria-valuenow', '25');
    act(() => {
      documents.focus();
    });
    await userEvent.keyboard('{ArrowRight}');
    expect(documents).toHaveAttribute('aria-valuenow', '30');

    // This separator reports the center, which is before it.
    const agent = screen.getByRole('separator', {
      name: 'Resize agent execution panel',
    });
    expect(agent).toHaveAttribute('aria-valuenow', '45');
    act(() => {
      agent.focus();
    });
    await userEvent.keyboard('{ArrowLeft}');
    expect(agent).toHaveAttribute('aria-valuenow', '40');

    // Narrowing the window and widening it again keeps the center and the stream.
    const resizeWindow = (width: number) => {
      act(() => {
        window.happyDOM.setViewport({ width });
        window.dispatchEvent(new Event('resize'));
      });
    };
    resizeWindow(500);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    resizeWindow(1024);
    expect(screen.getAllByRole('separator')).toHaveLength(2);
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(1);

    await click('Documents');
    await click('Agent execution');
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
  });

  it('SWB-18 shows one side panel at a time on a narrow screen', async () => {
    window.happyDOM.setViewport({ width: 500 });
    open(STORY);
    await click('turns 0');
    await click('Documents');
    await click('Agent execution');
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(
      screen.getByRole('complementary', { name: 'Agent execution' }),
    ).toBeVisible();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(1);
  });

  it('SWB-10 shows the live preview as provisional, and a gap interrupts that step', async () => {
    open(STORY);
    await click('Agent execution');
    await row();
    const stream = openStream();
    stream.ready();
    await userEvent.click(screen.getByRole('tab', { name: 'Live preview' }));
    const chunk = (seq: number, text: string) => {
      stream.send({
        type: 'preview',
        attemptId: LATEST,
        stepId: 'step',
        firstSeq: seq,
        lastSeq: seq,
        text,
      });
    };
    chunk(0, 'a');
    chunk(1, 'b');
    expect(await screen.findByText('ab')).toBeVisible();
    expect(screen.getByRole('heading', { name: /provisional/ })).toBeVisible();
    chunk(3, 'd');
    expect(
      await screen.findByText('The preview was interrupted.'),
    ).toBeVisible();
    chunk(4, 'e');
    expect(screen.getByText('The preview was interrupted.')).toBeVisible();
    expect(screen.queryByText(/^e$/)).not.toBeInTheDocument();
  });

  it('SWB-11 SWB-12 lists each tool call with its status and receipt', async () => {
    api.effects = true;
    open(STORY);
    await click('Agent execution');
    expect(
      await screen.findByText(/3\. lookup@2 · ok · receipt rcpt-9/),
    ).toBeVisible();
  });

  it('SWB-15 names a corrupt committed-changes record as unavailable, not empty', async () => {
    api.changesCorrupt = true;
    open(STORY);
    await click('Documents');
    expect(
      await screen.findByText(
        'The committed changes are unavailable: corrupt record.',
      ),
    ).toBeVisible();
  });

  it('SWB-6 follows the latest attempt again when the pick is cleared', async () => {
    open(STORY);
    await click('Agent execution');
    await pickOlder();
    expect(await row(/step-one-older/)).toBeVisible();
    await click('Follow latest');
    await waitFor(() => {
      expect(screen.queryByText(/step-one-older/)).toBeNull();
    });
    expect(await row()).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Follow latest' })).toBeNull();
  });

  it('SWB-7 closes a stream whose first event is not ready, and ignores malformed data', async () => {
    open(STORY);
    await click('Agent execution');
    await row();
    const stream = openStream();
    act(() => {
      stream.dispatchEvent(new MessageEvent('message', { data: 'not json' }));
    });
    expect(stream.closed).toBe(true);
    expect(await screen.findByText(/Live: unavailable/)).toBeVisible();
  });

  it('SWB-7 closes a stream that sends a valid frame before ready', async () => {
    open(STORY);
    await click('Agent execution');
    await row();
    const stream = openStream();
    stream.send({ type: 'heartbeat' });
    expect(stream.closed).toBe(true);
  });

  it('SWB-10 says the preview is unavailable where the stream carries none, and a snapshot clears it', async () => {
    open(STORY);
    await click('Agent execution');
    await row();
    const stream = openStream();
    stream.ready();
    await userEvent.click(screen.getByRole('tab', { name: 'Live preview' }));
    stream.send({
      type: 'preview',
      attemptId: LATEST,
      stepId: 'step',
      firstSeq: 0,
      lastSeq: 0,
      text: 'zz',
    });
    expect(await screen.findByText('zz')).toBeVisible();
    stream.send({ type: 'snapshot', attemptId: LATEST });
    await waitFor(() => {
      expect(screen.queryByText('zz')).toBeNull();
    });
    stream.send({ type: 'preview-unavailable' });
    expect(
      await screen.findByText('The preview is unavailable.'),
    ).toBeVisible();
  });

  it('SWB-15 withheld bodies, diffs and working tree read as unavailable with a reason', async () => {
    open(STORY);
    await click('Documents');
    for (const name of ['Working tree', 'Document bodies', 'Diffs']) {
      expect(
        await screen.findByText(new RegExp(`^${name}: unavailable \\(.+\\)`)),
      ).toBeVisible();
    }
  });

  it('SWB-16 an available section with no rows says so', async () => {
    api.emptySteps = true;
    open(STORY);
    await click('Agent execution');
    expect(await screen.findByText('No steps recorded.')).toBeVisible();
    expect(screen.getByText('not recorded')).toBeVisible();
  });

  it('SWB-16 announces loading politely in a status region that was already there', async () => {
    let release!: () => void;
    holds.manifest.set(
      LATEST,
      new Promise<void>((resolve) => (release = resolve)),
    );
    open(STORY);
    const status = within(
      screen.getByRole('group', { name: 'Developer panels' }),
    ).getByRole('status');
    expect(status).toHaveTextContent('');
    await click('Documents');
    await click('Agent execution');
    expect(status).toHaveTextContent(
      /Documents: loading the inspection manifest\..*Agent execution: loading the workbench\./,
    );
    release();
    expect(await row()).toBeVisible();
    await waitFor(() => {
      expect(status).toHaveTextContent('');
    });
  });

  it('SWB-12 SWB-16 a failed rows read shows the alert and never an empty or counted section', async () => {
    api.eventsStatus = 500;
    open(STORY);
    await click('Agent execution');
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText(/No steps recorded/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/No tool calls recorded/),
    ).not.toBeInTheDocument();
    expect(screen.queryByText(/^Steps/)).not.toBeInTheDocument();
    api.eventsStatus = 200;
    await click('Try again');
    expect(await row()).toBeVisible();
  });

  it.fails(
    "SWB-19 embedded: the panels' headings follow the player screen's h1",
    async () => {
      open(STORY);
      await click('Documents');
      expect(
        await screen.findByText('Committed publication changes'),
      ).toBeVisible();
      const [first] = screen.getAllByRole('heading');
      expect(first).toHaveTextContent('The story');
    },
  );

  it('SWB-19 moves focus from a panel control to the main content on concealment', async () => {
    const { client } = open(STORY);
    await click('Agent execution');
    await row();
    act(() => {
      screen.getByRole('button', { name: 'Agent execution' }).focus();
    });
    api.status = 404;
    await client.invalidateQueries();
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Agent execution' }),
      ).not.toBeInTheDocument();
    });
    expect(document.activeElement).toContainElement(
      screen.getByRole('button', { name: 'turns 0' }),
    );
    expect(document.activeElement).not.toBe(document.body);
  });

  it('SWB-19 moves focus to the main content when concealment removes a focused panel', async () => {
    const { client } = open(STORY);
    await click('Agent execution');
    await row();
    act(() => {
      screen.getByRole('tab', { name: 'Usage' }).focus();
    });
    api.status = 404;
    await client.invalidateQueries();
    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
    expect(document.activeElement).not.toBe(document.body);
    expect(document.activeElement).toContainElement(
      screen.getByRole('button', { name: 'turns 0' }),
    );
  });

  it('SWB-21 keeps the selected attempt and tab in the address as history entries', async () => {
    open(STORY);
    await click('Agent execution');
    await row();
    const entries = window.history.length;
    await pickOlder();
    expect(await row(/step-one-older/)).toBeVisible();
    const picked = window.location.href;
    await userEvent.click(screen.getByRole('tab', { name: 'Usage' }));
    const address = new URLSearchParams(window.location.search);
    expect(address.get('attempt')).toBe(OLDER);
    expect(address.get('tab')).toBe('usage');
    expect(window.history.length).toBe(entries + 2);
    // Back, as a browser does it: happy-dom does not restore same-document entries.
    act(() => {
      window.history.replaceState(null, '', picked);
      window.dispatchEvent(new PopStateEvent('popstate'));
    });
    await waitFor(() => {
      expect(screen.getByRole('tab', { name: 'Execution' })).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });
  });

  it('SWB-21 restores the selected attempt and tab from the address', async () => {
    window.history.replaceState(null, '', `/?attempt=${OLDER}&tab=usage`);
    open(STORY);
    await click('Agent execution');
    expect(
      await screen.findByText(/Booked subtotal: \$0\.123456789 /),
    ).toBeVisible();
    expect(screen.getByRole('tab', { name: 'Usage' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
  });
});
