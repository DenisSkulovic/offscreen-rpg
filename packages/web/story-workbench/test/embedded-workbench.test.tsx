import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor } from '@testing-library/react';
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

/** What the fake API answers; a test changes it between reads. */
let api: { status: number; stepId: string; changesStatus: number };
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
};

const refuse = () =>
  HttpResponse.json(
    { status: api.status, code: 'nope' },
    { status: api.status },
  );

beforeEach(() => {
  api = { status: 200, stepId: 'step-one', changesStatus: 200 };
  holds = { manifest: new Map(), changes: null };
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
        return HttpResponse.json(
          manifest(String(params.story), attempt ?? LATEST),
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
        return HttpResponse.json(
          changesPage(new URL(request.url).searchParams.get('after')),
        );
      },
    ),
    http.get(
      '*/api/dev/stories/:story/attempts/:attempt/events',
      ({ params }) => {
        if (api.status !== 200) {
          return refuse();
        }
        const suffix = params.attempt === OLDER ? '-older' : '';
        const story = params.story === OTHER_STORY ? 'other-' : '';
        return HttpResponse.json(page(`${story}${api.stepId}${suffix}`));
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
  return <button onClick={() => setCount(count + 1)}>turns {count}</button>;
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
    show: (story: string | undefined) => rerender(view(story)),
  };
}

const click = (name: string) =>
  userEvent.click(screen.getByRole('button', { name }));
const cached = (client: QueryClient) => client.getQueryCache().getAll().length;
const row = (text: string | RegExp = /step-one/) => screen.findByText(text);
const noRow = () =>
  expect(screen.queryByText(/step-one/)).not.toBeInTheDocument();

describe('EmbeddedWorkbench', () => {
  it('keeps the center mounted and inspects nothing until a panel opens', async () => {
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

  it('lists the selected publication changes as plain text and pages on request', async () => {
    open(STORY);
    expect(requests.filter((one) => /changes/.test(one))).toEqual([]);
    await click('Documents');
    // Literal text: the path is not markup.
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(screen.getByText(/Added \(passage\)/)).toBeVisible();
    expect(screen.getByText(new RegExp(id(701)))).toBeVisible();
    expect(screen.getByText('Diff: unavailable.')).toBeVisible();
    await click('Load more changes');
    expect(await screen.findByText(/notes\/two\.md/)).toBeVisible();
    expect(screen.getByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Load more changes' }),
    ).not.toBeInTheDocument();
    expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('asks for no changes of an attempt without a publication', async () => {
    open(STORY);
    await click('Documents');
    await click('Agent execution');
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    await userEvent.selectOptions(screen.getByRole('combobox'), OLDER);
    expect(
      await screen.findByText(/no publication: not applicable/),
    ).toBeVisible();
    expect(
      screen.queryByText(/story\/<b>one<\/b>\.md/),
    ).not.toBeInTheDocument();
  });

  it('offers a retry after a failed changes read and hides old pages', async () => {
    api.changesStatus = 500;
    open(STORY);
    await click('Documents');
    expect(await screen.findByText(/could not be read/)).toBeVisible();
    api.changesStatus = 200;
    await click('Retry');
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
  });

  it('says the manifest is loading, never "not applicable", until it has been read', async () => {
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

  it('offers a retry when the manifest cannot be read, and shows no publication verdict', async () => {
    api.status = 500;
    open(STORY);
    await click('Documents');
    expect(
      await screen.findByText('The inspection manifest could not be read.'),
    ).toBeVisible();
    expect(screen.queryByText(/not applicable/)).not.toBeInTheDocument();
    api.status = 200;
    await click('Retry');
    expect(await screen.findByText(/story\/<b>one<\/b>\.md/)).toBeVisible();
    expect(requests.every((one) => one.startsWith('GET '))).toBe(true);
  });

  it('ignores a late answer for a publication after the selection changed', async () => {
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
    await userEvent.selectOptions(screen.getByRole('combobox'), OLDER);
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

  it('removes the panels when the changes read is concealed', async () => {
    api.changesStatus = 404;
    open(STORY);
    await click('Documents');
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Documents' }),
      ).not.toBeInTheDocument(),
    );
    expect(screen.getByRole('button', { name: 'turns 0' })).toBeVisible();
  });

  it('closes the stream and forgets what was read when both panels close', async () => {
    const { client } = open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    await click('Agent execution');
    noRow();
    expect(FakeEventSource.open()).toHaveLength(0);
    await waitFor(() => expect(cached(client)).toBe(0));
  });

  it('removes panels and data on a refusal and leaves the center alone', async () => {
    const { client } = open(STORY);
    await click('turns 0');
    await click('Documents');
    await click('Agent execution');
    expect(await row()).toBeVisible();

    api.status = 404;
    FakeEventSource.open()[0]!.fail();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Agent execution' }),
      ).not.toBeInTheDocument(),
    );
    noRow();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(0);
    await waitFor(() => expect(cached(client)).toBe(0));
  });

  it('drops the previous story when the story changes', async () => {
    const { client, show } = open(STORY);
    await click('Agent execution');
    expect(await row(/\. step-one/)).toBeVisible();
    show(OTHER_STORY);
    expect(screen.queryByText(/\. step-one/)).not.toBeInTheDocument();
    expect(await row(/other-step-one/)).toBeVisible();
    expect(FakeEventSource.open()).toHaveLength(1);
    expect(FakeEventSource.open()[0]!.url).toContain(OTHER_STORY);
    await waitFor(() =>
      expect(
        client
          .getQueryCache()
          .getAll()
          .filter((query) => query.queryKey[2] === STORY),
      ).toHaveLength(0),
    );
  });

  it('hides everything after a lost stream until a re-read succeeds', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    FakeEventSource.open()[0]!.ready();

    api.status = 500;
    FakeEventSource.open()[0]!.fail();
    noRow();
    expect(await screen.findByRole('alert')).toBeVisible();
    noRow();

    api.status = 200;
    await click('Try again');
    expect(await row()).toBeVisible();
  });

  it('keeps a picked attempt when updates arrive', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    await userEvent.selectOptions(screen.getByRole('combobox'), OLDER);
    expect(await row(/step-one-older/)).toBeVisible();

    const stream = FakeEventSource.open()[0]!;
    stream.ready();
    api.stepId = 'changed';
    stream.send({ type: 'changed' });
    expect(await row(/changed-older/)).toBeVisible();
    expect(screen.getByRole('combobox')).toHaveValue(OLDER);
  });

  it('re-reads on a heartbeat when the hint for a changed row was lost', async () => {
    const { client } = open(STORY);
    await click('Agent execution');
    expect(await row()).toBeVisible();
    await userEvent.selectOptions(screen.getByRole('combobox'), OLDER);
    expect(await row(/step-one-older/)).toBeVisible();
    const stream = FakeEventSource.open()[0]!;
    stream.ready();
    expect(await screen.findByText(/Live: live/)).toBeVisible();
    await waitFor(() => expect(client.isFetching()).toBe(0));

    // Same step ordinal, and no `changed` or `timeline` frame announces it.
    api.stepId = 'rewritten';
    stream.send({ type: 'heartbeat' });

    expect(await row(/rewritten-older/)).toBeVisible();
    expect(screen.getByRole('combobox')).toHaveValue(OLDER);
    expect(FakeEventSource.opened).toHaveLength(1);
  });

  it('polls without a stream and re-reads rows that changed in place', async () => {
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

  it('treats a silent stream as lost, and a heartbeat keeps it alive', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open(STORY);
    act(() => {
      screen.getByRole('button', { name: 'Agent execution' }).click();
    });
    const stream = FakeEventSource.open()[0]!;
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

  it('resizes the side panels with the keyboard around the same center', async () => {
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
    act(() => documents.focus());
    await userEvent.keyboard('{ArrowRight}');
    expect(documents).toHaveAttribute('aria-valuenow', '30');

    // This separator reports the center, which is before it.
    const agent = screen.getByRole('separator', {
      name: 'Resize agent execution panel',
    });
    expect(agent).toHaveAttribute('aria-valuenow', '45');
    act(() => agent.focus());
    await userEvent.keyboard('{ArrowLeft}');
    expect(agent).toHaveAttribute('aria-valuenow', '40');

    // Narrowing the window and widening it again keeps the center and the stream.
    const resizeWindow = (width: number) =>
      act(() => {
        window.happyDOM.setViewport({ width });
        window.dispatchEvent(new Event('resize'));
      });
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

  it('shows one side panel at a time on a narrow screen', async () => {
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
});
