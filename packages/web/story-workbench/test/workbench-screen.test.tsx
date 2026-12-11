import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { http, HttpResponse } from 'msw';
import { Component, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { WorkbenchScreen } from '../src';
import { nextPreview } from '../src/live/use-dev-events';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const ATTEMPT = id(2);

const entry = {
  admissionId: id(3),
  purpose: 'opening',
  attemptId: ATTEMPT,
  attemptOrdinal: 1,
  status: 'published',
  publicationSequence: 1,
};
const manifest = {
  storyId: STORY,
  phase: 'completed',
  revision: 'r1',
  cursor: 'c0',
  selected: {
    ...entry,
    publicationId: null,
    startState: null,
    heldReason: null,
    failureCode: null,
  },
  attempts: [entry],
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
};
const page = {
  steps: [
    {
      ordinal: 1,
      stepId: 'step-one',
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
};

const base = `*/api/dev/stories/${STORY}`;
const events = http.get(`${base}/attempts/${ATTEMPT}/events`, () =>
  HttpResponse.json(page),
);

class Boundary extends Component<{ children: ReactNode }, { hit: boolean }> {
  override state = { hit: false };
  static getDerivedStateFromError = () => ({ hit: true });
  override render = () =>
    this.state.hit ? <p>not found</p> : this.props.children;
}

function open() {
  const client = new QueryClient();
  render(
    <QueryClientProvider client={client}>
      <Boundary>
        <WorkbenchScreen storyId={STORY} ownerTag={OWNER_TAG} />
      </Boundary>
    </QueryClientProvider>,
  );
  return client;
}

describe('WorkbenchScreen', () => {
  it('SWB-3 SWB-12 shows rows and coverage labels, and tabs send only reads', async () => {
    const methods: string[] = [];
    server.events.on('request:start', ({ request }) => {
      methods.push(request.method);
    });
    server.use(
      http.get(`${base}/workbench`, () => HttpResponse.json(manifest)),
      events,
    );
    open();
    expect(await screen.findByText(/step-one/)).toBeInTheDocument();
    expect(screen.getByText('not recorded')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Live preview' }));
    expect(screen.getByText('The preview is unavailable.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('tab', { name: 'Execution' }));
    expect(new Set(methods)).toEqual(new Set(['GET']));
    server.events.removeAllListeners();
  });

  it('SWB-14 shows the admitted configuration as literal text, with no extra requests', async () => {
    const methods: string[] = [];
    server.events.on('request:start', ({ request }) => {
      methods.push(`${request.method} ${new URL(request.url).pathname}`);
    });
    const hostile = '<img src=x onerror=alert(1)>';
    server.use(
      http.get(`${base}/workbench`, () =>
        HttpResponse.json({
          ...manifest,
          context: {
            ...manifest.context,
            profile: { ...manifest.context.profile, name: hostile },
            skills: [
              { skillVersionId: id(50), name: 'tone-guide', version: 2 },
            ],
            skillsTruncated: true,
            references: [{ alias: 'world', collectionId: id(51), edition: 0 }],
          },
        }),
      ),
      events,
    );
    open();
    expect(await screen.findByText(/step-one/)).toBeInTheDocument();
    expect(screen.getByText('Admitted configuration')).toBeInTheDocument();
    expect(
      screen.getByText('Configured, not proof of model input or tool use'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(hostile.replace(/[()]/g, '\\$&'))),
    ).toBeInTheDocument();
    expect(document.querySelector('img')).toBeNull();
    expect(
      screen.getByText(/Chosen option 0 \(zero-based\)/),
    ).toBeInTheDocument();
    expect(
      screen.getByText(new RegExp(manifest.context.profile.profileId)),
    ).toBeInTheDocument();
    expect(screen.getByText(/tone-guide v2/)).toBeInTheDocument();
    expect(screen.getByText(/world · edition 0/)).toBeInTheDocument();
    expect(screen.getByText(/Only the first 1 skills/)).toBeInTheDocument();
    expect(methods.every((m) => m.startsWith('GET '))).toBe(true);
    expect(methods.some((m) => !/workbench|events/.test(m))).toBe(false);
    server.events.removeAllListeners();
  });

  it('SWB-12 names an unavailable configuration instead of showing none', async () => {
    server.use(
      http.get(`${base}/workbench`, () =>
        HttpResponse.json({
          ...manifest,
          context: { state: 'unavailable', coverage: 'not applicable' },
        }),
      ),
      events,
    );
    open();
    expect(await screen.findByText(/step-one/)).toBeInTheDocument();
    expect(screen.getByText('not applicable')).toBeInTheDocument();
    expect(screen.queryByText(/Reference pins/)).not.toBeInTheDocument();
  });

  it('SWB-2 clears the panes when a re-read answers 404', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {});
    let revoked = false;
    server.use(
      http.get(`${base}/workbench`, () =>
        revoked
          ? HttpResponse.json({ code: 'not_found' }, { status: 404 })
          : HttpResponse.json(manifest),
      ),
      events,
    );
    const client = open();
    expect(await screen.findByText(/step-one/)).toBeInTheDocument();
    revoked = true;
    void client.invalidateQueries();
    expect(await screen.findByText('not found')).toBeInTheDocument();
    expect(screen.queryByText(/step-one/)).not.toBeInTheDocument();
  });

  it('preview assembly interrupts on a gap and does not resume that step', () => {
    const chunk = (seq: number, text: string) => ({
      type: 'preview' as const,
      attemptId: ATTEMPT,
      stepId: 's',
      firstSeq: seq,
      lastSeq: seq,
      text,
    });
    const started = nextPreview(undefined, chunk(0, 'a'));
    expect(nextPreview(started, chunk(1, 'b')).text).toBe('ab');
    const gapped = nextPreview(started, chunk(2, 'c'));
    expect(gapped).toMatchObject({ text: '', interrupted: true });
    expect(nextPreview(gapped, chunk(3, 'd')).text).toBe('');
  });
});
