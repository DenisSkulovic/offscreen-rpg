import { OwnerScope } from '@offscreen/authn-web';
import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HttpResponse } from 'msw';
import { Component, type ReactNode, useState } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { inspectionApi, pagedChanges, refusal } from '../../test/fixtures/api';
import {
  FakeEventSource,
  installEventSource,
  piece,
  ready,
  stream,
} from '../../test/fixtures/event-source';
import {
  attempt,
  LATEST,
  OLDER,
  OTHER_STORY,
  OWNER_TAG,
  steps,
  STORY,
} from '../../test/fixtures/evidence';
import {
  cached,
  click,
  line,
  pickOlder,
  renderWithClient,
  text,
  until,
} from '../../test/fixtures/render';
import { setWidth } from '../../test/fixtures/viewport';
import { EmbeddedWorkbench } from '../components/embedded-workbench';
import { WorkbenchScreen } from './workbench-screen';

let api: ReturnType<typeof inspectionApi>;

beforeEach(() => {
  installEventSource();
  api = inspectionApi();
});
afterEach(() => {
  setWidth(1024);
});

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
  const view = (story: string | undefined, ownerTag = OWNER_TAG) => (
    <EmbeddedWorkbench storyId={story} ownerTag={ownerTag}>
      <Player />
    </EmbeddedWorkbench>
  );
  const { client, rerender } = renderWithClient(view(storyId));
  return {
    client,
    show: (story: string | undefined, ownerTag?: string) => {
      rerender(view(story, ownerTag));
    },
  };
}

class Boundary extends Component<{ children: ReactNode }, { hit: boolean }> {
  override state = { hit: false };
  static getDerivedStateFromError = () => ({ hit: true });
  override render = () =>
    this.state.hit ? <p>not found</p> : this.props.children;
}

const openFull = () =>
  renderWithClient(
    <Boundary>
      <WorkbenchScreen storyId={STORY} ownerTag={OWNER_TAG} />
    </Boundary>,
  ).client;

const onlyReads = () => api.requests.every((one) => one.startsWith('GET '));

describe('EmbeddedWorkbench', () => {
  // Not built: the resizable group shows its panels in DOM order, so the documents come first.
  it.fails(
    "SWB-41 the player's heading comes before the headings of the panels",
    async () => {
      open(STORY);
      await click('Documents');
      expect(
        await screen.findByRole('heading', { name: 'Documents' }),
      ).toBeVisible();
      expect(screen.getAllByRole('heading')[0]).toHaveTextContent('The story');
    },
  );

  it('SWB-3 SWB-4 SWB-23 keeps the center mounted, reads nothing until a panel opens, and only reads', async () => {
    const { show } = open(undefined);
    await click('turns 0');
    expect(
      screen.queryByRole('button', { name: 'Agent execution' }),
    ).not.toBeInTheDocument();
    show(STORY);
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(api.requests).toEqual([]);

    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
    expect(api.requests).toContain(`GET /api/dev/stories/${STORY}/steps`);
    expect(onlyReads()).toBe(true);
  });

  it('SWB-6 SWB-21 a pick shows that attempt and becomes a history entry with its address', async () => {
    open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    const entries = window.history.length;
    await pickOlder();
    expect(await text('one-older')).toBeVisible();
    expect(new URLSearchParams(window.location.search).get('attempt')).toBe(
      OLDER,
    );
    expect(window.history.length).toBe(entries + 1);
  });

  it('SWB-6 SWB-21 shows the attempt that the address names, and follows the latest again', async () => {
    window.history.replaceState(null, '', `/?attempt=${OLDER}`);
    open(STORY);
    await click('Agent execution');
    expect(await text('one-older')).toBeVisible();

    await click('Follow the latest');

    expect(await text('one-latest')).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it('SWB-6 SWB-32 opens the documents panel on the picked attempt and pages through the Library changes', async () => {
    pagedChanges();
    api.answer(() =>
      HttpResponse.json(
        steps('one', {
          passage: 0,
          attempts: [
            attempt(OLDER, 'failed', 'x', {
              published: [{ path: 'older.md', version: 1 }],
            }),
            attempt(LATEST, 'published', 'y'),
          ],
        }),
      ),
    );
    window.history.replaceState(null, '', `/?attempt=${OLDER}`);
    open(STORY);
    await click('Documents');
    expect(await line('older.md (version 1)')).toBeVisible();
    expect(await line('added: a.md')).toBeVisible();
    expect(api.requests).toContain(
      `GET /api/dev/stories/${STORY}/passages/0/changes`,
    );
    await click('More Library changes');
    expect(await line('removed: b.md')).toBeVisible();
    expect(onlyReads()).toBe(true);
  });

  it('SWB-10 watches the live preview of the running attempt', async () => {
    api.answer(() =>
      HttpResponse.json(
        steps('one', { attempts: [attempt(LATEST, 'running', 'one-latest')] }),
      ),
    );
    open(STORY);
    await click('Agent execution');
    await text('one-latest');
    await waitFor(() => {
      expect(stream().url).toContain(`attempt=${LATEST}`);
    });
    act(() => {
      stream().emit(ready);
      stream().emit(piece(LATEST, 1, 1, 'Once upon'));
    });
    expect(await text('Once upon')).toBeVisible();
    act(() => {
      stream().emit({ type: 'preview-unavailable' });
    });
    expect(await text('The preview is unavailable.')).toBeVisible();
  });

  it('SWB-2 removes the panels and data on a refusal and leaves the center alone', async () => {
    api.answer(refusal(404, 'not_found'));
    open(STORY);
    await click('Agent execution');
    await waitFor(() => {
      expect(
        screen.queryByRole('button', { name: 'Agent execution' }),
      ).not.toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: 'turns 0' })).toBeVisible();
    expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
  });

  it.each([
    ['another story', OTHER_STORY, OWNER_TAG],
    ['another account', STORY, 'owner-2'],
  ])(
    'SWB-2 SWB-5 a refusal for one story and account does not conceal %s',
    async (_, story, ownerTag) => {
      api.answer(refusal(404, 'not_found'));
      const { show } = open(STORY);
      await click('Agent execution');
      await waitFor(() => {
        expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
      });
      api.answer(() => HttpResponse.json(steps('other')));
      show(story, ownerTag);
      expect(await text('other-latest')).toBeVisible();
    },
  );

  it('SWB-42 SWB-2 moves focus to the content when the panel holding it is removed', async () => {
    open(STORY);
    await click('Agent execution');
    await text('one-latest');
    act(() => {
      screen.getByRole('combobox', { name: 'Attempt' }).focus();
    });
    api.answer(refusal(404, 'not_found'));
    act(() => {
      stream().emit(ready);
    });
    await waitFor(() => {
      expect(screen.queryByRole('complementary')).not.toBeInTheDocument();
    });
    expect(document.activeElement?.id).toBe('workbench-center');
  });

  it('SWB-27 a read refused because the session changed removes what was read for the previous account', async () => {
    renderWithClient(
      <OwnerScope ownerTag={OWNER_TAG}>
        <EmbeddedWorkbench storyId={STORY} ownerTag={OWNER_TAG}>
          <Player />
        </EmbeddedWorkbench>
      </OwnerScope>,
    );
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    act(() => {
      stream().emit(ready);
    });
    api.answer(refusal(409, 'web_owner_changed'));
    act(() => {
      stream().emit({ type: 'changed' });
    });
    const alert = await screen.findByRole('alert');
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    expect(screen.queryByText('The story')).not.toBeInTheDocument();
    expect(alert).toHaveTextContent('Your session needs refreshing');
  });

  it('SWB-5 drops the previous story when the story changes', async () => {
    const { show } = open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    act(() => {
      stream().emit(ready);
    });
    api.answer(() => HttpResponse.json(steps('other')));
    show(OTHER_STORY);
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    // The new story's stream has confirmed nothing yet.
    expect(await text('The preview is unavailable.')).toBeVisible();
    expect(await text('other-latest')).toBeVisible();
  });

  it('SWB-9 SWB-23 reads again by polling without a stream, and forgets what was read when the panels close', async () => {
    vi.stubGlobal('EventSource', undefined);
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const { client } = open(STORY);
    await click('Agent execution');
    expect(await text('one-latest')).toBeVisible();
    api.answer(() => HttpResponse.json(steps('next')));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(16_000);
    });
    expect(await text('next-latest')).toBeVisible();
    await click('Agent execution');
    expect(cached(client)).toBe(0);
  });

  it('SWB-17 resizes the side panels with the keyboard around the same center', async () => {
    // happy-dom does no layout, and the panel group waits for a non-zero width.
    vi.spyOn(HTMLElement.prototype, 'offsetWidth', 'get').mockReturnValue(1000);
    open(STORY);
    await click('turns 0');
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
    expect(screen.getByRole('button', { name: 'turns 1' })).toBeVisible();
  });

  it('SWB-18 shows one of two saved panels on a narrow screen', async () => {
    window.localStorage.setItem(
      'offscreen.workbench.panels',
      JSON.stringify({ documents: true, agent: true }),
    );
    setWidth(500);
    open(STORY);
    expect(await text('one-latest')).toBeVisible();
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
  });

  it('SWB-18 shows one side panel at a time on a narrow screen', async () => {
    setWidth(500);
    open(STORY);
    await click('turns 0');
    await click('Documents');
    await click('Agent execution');
    expect(screen.getAllByRole('complementary')).toHaveLength(1);
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });
});

describe('WorkbenchScreen', () => {
  it('SWB-3 SWB-12 shows the steps and sends only reads', async () => {
    openFull();
    expect(await text('one-latest')).toBeInTheDocument();
    expect(api.requests).toContain(`GET /api/dev/stories/${STORY}/steps`);
    expect(onlyReads()).toBe(true);
  });

  it('SWB-2 clears the panes when a re-read answers 404', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const client = openFull();
    expect(await text('one-latest')).toBeInTheDocument();
    api.answer(refusal(404, 'not_found'));
    await client.invalidateQueries();
    expect(await text('not found')).toBeInTheDocument();
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
  });

  it('SWB-28 reads once for each refused stream, and opens none after a read answers 404', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const pass = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));
    const stepsReads = () =>
      api.requests.filter((request) => request.endsWith('/steps'));
    openFull();
    await text('one-latest');
    act(() => {
      stream().emit(ready);
    });
    await until(() => {
      expect(stepsReads()).toHaveLength(2);
    });
    act(() => {
      stream().refuse();
    });
    await until(() => {
      expect(stepsReads()).toHaveLength(3);
    });
    await pass(2_000);
    expect(FakeEventSource.opened).toHaveLength(2);
    // The stream was already lost, so only the read before the next opening is left to ask.
    api.answer(refusal(404, 'not_found'));
    act(() => {
      stream().refuse();
    });
    await until(() => {
      expect(stepsReads()).toHaveLength(4);
    });
    expect(await text('not found')).toBeInTheDocument();
    await pass(120_000);
    expect(FakeEventSource.opened).toHaveLength(2);
    expect(stepsReads()).toHaveLength(4);
  });

  it('SWB-19 keeps one heading outline', async () => {
    openFull();
    expect(await text('one-latest')).toBeInTheDocument();
    const levels = screen
      .getAllByRole('heading')
      .map((heading) => Number(heading.tagName.slice(1)));
    expect(levels[0]).toBe(1);
    expect(levels.filter((level) => level === 1)).toHaveLength(1);
    levels.forEach((level, index) => {
      expect(level).toBeLessThanOrEqual((levels[index - 1] ?? 0) + 1);
    });
  });

  it('SWB-20 frames the page and links back to the story as every page does', async () => {
    openFull();
    expect(await text('one-latest')).toBeInTheDocument();
    expect(screen.getByRole('main')).toHaveAttribute('data-slot', 'page');
    expect(
      screen.getByRole('heading', { level: 1, name: 'Story workbench' }),
    ).toHaveAttribute('data-slot', 'page-header-title');
    const link = within(
      screen.getByRole('navigation', { name: 'Story' }),
    ).getByRole('link', { name: 'Go to Now' });
    expect(link).toHaveClass('text-link');
    expect(link).toHaveAttribute('href', `/stories/${STORY}`);
  });
});
