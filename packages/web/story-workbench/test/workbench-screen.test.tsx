import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen } from '@testing-library/react';
import { http, HttpResponse } from 'msw';
import { Component, type ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { WorkbenchScreen } from '../src';
import { server } from './server';

const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STORY = id(1);
const ATTEMPT = id(2);

const steps = [
  {
    stepId: id(3),
    mode: 'live',
    configuration: {
      revision: 1,
      profile: null,
      ownStorytellerPrompt: false,
    },
    passage: null,
    attempts: [
      {
        attemptId: ATTEMPT,
        state: 'published',
        failure: null,
        coverage: { calls: 'recorded', toolCalls: 'recorded' },
        calls: [
          {
            input: 'step-one',
            inputContent: 'present',
            output: 'done',
            outputContent: 'present',
          },
        ],
        toolCalls: [],
        published: [],
        expense: '0',
      },
    ],
    workspace: [],
  },
];

const base = `*/api/dev/stories/${STORY}`;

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
  it('SWB-3 SWB-12 shows the steps and sends only reads', async () => {
    const methods: string[] = [];
    server.events.on('request:start', ({ request }) => {
      methods.push(request.method);
    });
    server.use(http.get(`${base}/steps`, () => HttpResponse.json(steps)));
    open();
    expect(await screen.findByText('step-one')).toBeInTheDocument();
    expect(new Set(methods)).toEqual(new Set(['GET']));
    server.events.removeAllListeners();
  });

  it('SWB-2 clears the panes when a re-read answers 404', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    let revoked = false;
    server.use(
      http.get(`${base}/steps`, () =>
        revoked
          ? HttpResponse.json({ code: 'not_found' }, { status: 404 })
          : HttpResponse.json(steps),
      ),
    );
    const client = open();
    expect(await screen.findByText('step-one')).toBeInTheDocument();
    revoked = true;
    await client.invalidateQueries();
    expect(await screen.findByText('not found')).toBeInTheDocument();
    expect(screen.queryByText('step-one')).not.toBeInTheDocument();
  });

  it('SWB-11 shows each attempt with its state', async () => {
    server.use(
      http.get(`${base}/steps`, () =>
        HttpResponse.json([
          {
            ...steps[0],
            attempts: [{ ...steps[0]?.attempts[0], state: 'failed' }],
          },
        ]),
      ),
    );
    open();
    expect(await screen.findByText('failed')).toBeVisible();
  });

  it('SWB-19 keeps one heading outline', async () => {
    server.use(http.get(`${base}/steps`, () => HttpResponse.json(steps)));
    open();
    expect(await screen.findByText('step-one')).toBeInTheDocument();
    const levels = screen
      .getAllByRole('heading')
      .map((heading) => Number(heading.tagName.slice(1)));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    levels.forEach((level, index) => {
      expect(level).toBeLessThanOrEqual((levels[index - 1] ?? 0) + 1);
    });
  });

  it('SWB-20 uses the design system badge and the link token', async () => {
    server.use(http.get(`${base}/steps`, () => HttpResponse.json(steps)));
    open();
    expect(await screen.findByText('step-one')).toBeInTheDocument();
    expect(screen.getByText('published')).toHaveAttribute('data-slot', 'badge');
    expect(screen.getByRole('link', { name: 'Go to Now' })).toHaveClass(
      'text-link',
    );
  });
});
