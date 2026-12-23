import { act, screen, waitFor, within } from '@testing-library/react';
import { delay, http, HttpResponse } from 'msw';
import { type ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  holdSteps,
  inspectionApi,
  refusal,
  CHANGES_PATH,
  STEPS_PATH,
} from '../../test/fixtures/api';
import {
  installEventSource,
  piece,
  ready,
  stream,
} from '../../test/fixtures/event-source';
import {
  LATEST,
  OLDER,
  OWNER_TAG,
  steps,
  STORY,
} from '../../test/fixtures/evidence';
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
  return element;
}

function open(
  panels: { documents?: boolean; agent?: boolean } = { agent: true },
  more: Partial<ComponentProps<typeof InspectionSession>> = {},
) {
  const onPickAttempt = vi.fn();
  const onConcealed = vi.fn();
  const view = renderWithClient(
    <InspectionSession
      storyId={STORY}
      ownerTag={OWNER_TAG}
      documentsElement={panels.documents ? panel('Documents') : null}
      agentElement={panels.agent ? panel('Agent execution') : null}
      attempt={undefined}
      onPickAttempt={onPickAttempt}
      onConcealed={onConcealed}
      {...more}
    />,
  );
  return { ...view, onPickAttempt, onConcealed };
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
  it('SWB-4 heads and fills only the panels it is given, and reads changes only for documents', async () => {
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

  it('SWB-15 reads the changes of the passage for the open documents panel', async () => {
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

  it('SWB-6 reports a pick and shows the attempt it is given', async () => {
    const { onPickAttempt } = open({ agent: true }, { attempt: OLDER });
    expect(await text('one-older')).toBeVisible();
    await click('Follow the latest');
    expect(onPickAttempt).toHaveBeenCalledWith(undefined);
  });

  it('SWB-16 says it is loading until the read answers', async () => {
    const release = holdSteps('one');
    open();
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Loading the steps',
    );
    release();
    expect(await text('one-latest')).toBeVisible();
  });

  it('SWB-16 a failed read is an alert with a retry', async () => {
    api.answer(() => HttpResponse.json({ code: 'x' }, { status: 503 }));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Steps could not be read.',
    );
    api.answer(() => HttpResponse.json(steps('two')));
    await click('Try again');
    expect(await text('two-latest')).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('SWB-10 shows provisional preview text, and a gap interrupts it', async () => {
    open();
    expect(await text('The preview is unavailable.')).toBeVisible();
    emit(ready);
    await text(/Live preview \(provisional\)/);
    emit(piece(LATEST, 1, 2, 'Once '), piece(LATEST, 3, 3, 'upon'));
    expect(await text('Once upon')).toBeVisible();
    emit(piece(LATEST, 7, 7, 'lost'));
    expect(await text('The preview was interrupted.')).toBeVisible();
  });

  it('SWB-10 says the preview is unavailable where the stream carries none', async () => {
    open();
    await text('one-latest');
    emit(ready, { type: 'preview-unavailable' });
    expect(await text('The preview is unavailable.')).toBeVisible();
  });

  it('SWB-8 hides the evidence after a lost stream until a read succeeds again', async () => {
    open();
    expect(await text('one-latest')).toBeVisible();
    emit(ready);
    const release = holdSteps('back');
    act(() => {
      stream().fail();
    });
    await waitFor(() => {
      expect(screen.queryByText('one-latest')).not.toBeInTheDocument();
    });
    release();
    expect(await text('back-latest')).toBeVisible();
  });

  it('SWB-8 treats a silent stream as lost', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    open();
    await text('one-latest');
    emit(ready);
    expect(
      screen.queryByText('The preview is unavailable.'),
    ).not.toBeInTheDocument();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(31_000);
    });
    expect(await text('The preview is unavailable.')).toBeVisible();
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
