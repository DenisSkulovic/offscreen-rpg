import { act, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import {
  holdSteps,
  inspectionApi,
  refusal,
  CHANGES_PATH,
  STEPS_PATH,
} from '../../test/fixtures/api';
import {
  installEventSource,
  ready,
  stream,
} from '../../test/fixtures/event-source';
import { OLDER, OWNER_TAG, steps, STORY } from '../../test/fixtures/evidence';
import { click, renderWithClient, text } from '../../test/fixtures/render';
import { server } from '../../test/server';
import { InspectionSession } from './inspection-session';

let api: ReturnType<typeof inspectionApi>;

beforeEach(() => {
  installEventSource();
  api = inspectionApi();
});

/** The elements the panels hand the session to put their content into. */
function panel(name: string) {
  const element = document.createElement('aside');
  element.setAttribute('aria-label', name);
  document.body.append(element);
  // Files share one page, and the cleanup only removes what was rendered.
  onTestFinished(() => {
    element.remove();
  });
  return element;
}

function open(
  panels: { documents?: boolean; agent?: boolean } = { agent: true },
) {
  const onConcealed = vi.fn();
  const view = renderWithClient(
    <InspectionSession
      storyId={STORY}
      ownerTag={OWNER_TAG}
      documentsElement={panels.documents ? panel('Documents') : null}
      agentElement={panels.agent ? panel('Agent execution') : null}
      onConcealed={onConcealed}
    />,
  );
  return { ...view, onConcealed };
}

const emit = (...frames: object[]) => {
  act(() => {
    for (const frame of frames) {
      stream().emit(frame);
    }
  });
};
const changesAsked = () =>
  api.requests.filter((one) => one.includes('/changes'));

describe('InspectionSession', () => {
  it('SWB-44 hands the agent panel the prepared step of the read', async () => {
    server.use(
      http.get(STEPS_PATH, () =>
        HttpResponse.json(
          steps('set', {
            passage: null,
            attempts: [],
            prepared: { published: [{ path: 'keeper.md', version: 1 }] },
          }),
        ),
      ),
    );
    open();
    expect(await text('keeper.md')).toBeVisible();
  });

  it('SWB-23 heads and fills only the panels it is given, and reads changes only for documents', async () => {
    open();
    const agent = screen.getByRole('complementary', {
      name: 'Agent execution',
    });
    expect(
      within(agent).getByRole('heading', { name: 'Agent execution' }),
    ).toBeVisible();
    expect(await text('one-latest')).toBeVisible();
    expect(
      screen.queryByRole('heading', { name: 'Documents' }),
    ).not.toBeInTheDocument();
    expect(changesAsked()).toEqual([]);
  });

  it('SWB-32 reads the changes of the passage for the open documents panel', async () => {
    open({ documents: true });
    const documents = screen.getByRole('complementary', { name: 'Documents' });
    expect(
      within(documents).getByRole('heading', { name: 'Documents' }),
    ).toBeVisible();
    expect(await text('No Library document changed.')).toBeVisible();
    expect(changesAsked()).toEqual([
      `GET /api/dev/stories/${STORY}/passages/1/changes`,
    ]);
  });

  it('SWB-6 shows the attempt the address names, and follows the latest again', async () => {
    window.history.replaceState(null, '', `/?attempt=${OLDER}`);
    open();
    expect(await text('one-older')).toBeVisible();
    await click('Follow the latest');
    expect(await text('one-latest')).toBeVisible();
    expect(window.location.search).toBe('');
  });

  it.each([
    ['Documents', { documents: true }, 'files', 'one-draft'],
    ['Agent execution', { agent: true }, 'steps', 'one-latest'],
  ])(
    'SWB-16 SWB-20 the %s panel shows that it is loading, then the failure with a retry, then what was read',
    async (name, panels, what, evidence) => {
      const release = holdSteps(refusal(503, 'unavailable'));
      open(panels);
      const inside = within(screen.getByRole('complementary', { name }));
      const loading = await inside.findByText(`Loading the ${what}`);
      expect(loading.parentElement).toHaveRole('status');
      release();
      expect(await inside.findByRole('alert')).toHaveTextContent(
        new RegExp(`${what} could not be read.`, 'i'),
      );
      expect(inside.queryByRole('status')).not.toBeInTheDocument();
      server.use(http.get(STEPS_PATH, () => HttpResponse.json(steps('one'))));
      await click('Try again');
      expect(await text(evidence)).toBeVisible();
      expect(inside.queryByRole('alert')).not.toBeInTheDocument();
    },
  );

  it('SWB-39 a re-read that fails hides the earlier rows until one succeeds', async () => {
    open();
    await text('one-latest');
    emit(ready);
    api.answer(refusal(503, 'unavailable'));
    emit({ type: 'changed' });
    expect(await screen.findByRole('alert')).toBeVisible();
    expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    expect(screen.queryByText(/has not worked on/)).not.toBeInTheDocument();
    api.answer(() => HttpResponse.json(steps('two')));
    await click('Try again');
    expect(await text('two-latest')).toBeVisible();
  });

  it('SWB-8 hides the evidence after a lost stream until a read succeeds again', async () => {
    open();
    expect(await text('one-latest')).toBeVisible();
    emit(ready);
    const release = holdSteps(() => HttpResponse.json(steps('back')));
    act(() => {
      stream().fail();
    });
    await waitFor(() => {
      expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    });
    release();
    expect(await text('back-latest')).toBeVisible();
  });

  it('SWB-9 reads again when the stream says something changed', async () => {
    open();
    await text('one-latest');
    emit(ready);
    api.answer(() => HttpResponse.json(steps('fresh')));
    emit({ type: 'changed' });
    expect(await text('fresh-latest')).toBeVisible();
  });

  it.each([
    ['steps', STEPS_PATH],
    ['changes', CHANGES_PATH],
  ])(
    'SWB-2 shows nothing and reports it when the %s read answers not found',
    async (_, path) => {
      server.use(
        http.get(path, async () => {
          await delay(0);
          return refusal(404, 'not_found')();
        }),
      );
      const { onConcealed } = open({ documents: true, agent: true });
      await waitFor(() => {
        expect(onConcealed).toHaveBeenCalled();
      });
      expect(screen.queryByRole('heading')).not.toBeInTheDocument();
      expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    },
  );
});
