import { onlineManager, QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { HttpResponse } from 'msw';
import { inspectionApi, refusal } from '../../test/fixtures/api';
import {
  FakeEventSource,
  installEventSource,
  ready,
  stream,
} from '../../test/fixtures/event-source';
import {
  attempt,
  LATEST,
  OWNER_TAG,
  steps,
  STORY,
} from '../../test/fixtures/evidence';
import { providing } from '../../test/fixtures/render';

import { useInspectionEvidence } from './use-inspection-evidence';

beforeEach(installEventSource);
afterEach(() => {
  onlineManager.setOnline(true);
});

/** The evidence for an open panel, with a live stream, so no polling reads beside it. */
function openPanel() {
  const { result } = renderHook(
    () =>
      useInspectionEvidence({
        storyId: STORY,
        ownerTag: OWNER_TAG,
        attempt: undefined,
        withChanges: false,
        onConcealed: vi.fn(),
      }),
    { wrapper: providing(new QueryClient()) },
  );
  act(() => {
    stream().emit(ready);
  });
  return result;
}
/** The browser is back, and whatever that sends has had time to leave. */
const reconnect = () =>
  act(async () => {
    onlineManager.setOnline(true);
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

describe('useInspectionEvidence', () => {
  it('SWB-6 shows the latest attempt when none is picked', async () => {
    inspectionApi();
    const { result } = renderHook(
      () =>
        useInspectionEvidence({
          storyId: STORY,
          ownerTag: OWNER_TAG,
          attempt: undefined,
          withChanges: false,
          onConcealed: vi.fn(),
        }),
      { wrapper: providing(new QueryClient()) },
    );
    await waitFor(() => {
      expect(result.current.chosen?.attempt.attemptId).toBe(LATEST);
    });
  });

  it('SWB-2 reports a refused read once, and nothing is left of it', async () => {
    inspectionApi().answer(refusal(404, 'not_found'));
    const onConcealed = vi.fn();
    const { result } = renderHook(
      () =>
        useInspectionEvidence({
          storyId: STORY,
          ownerTag: OWNER_TAG,
          attempt: undefined,
          withChanges: true,
          onConcealed: () => {
            onConcealed();
          },
        }),
      { wrapper: providing(new QueryClient()) },
    );
    await waitFor(() => {
      expect(result.current.concealed).toBe(true);
    });
    expect(onConcealed).toHaveBeenCalledOnce();
    expect(result.current.attempts).toEqual([]);
  });

  it('SWB-10 SWB-28 streams the running attempt, keeps to it over a loss, and lets it go once it ended', async () => {
    const api = inspectionApi();
    const latest = (state: string) => () =>
      HttpResponse.json(
        steps('one', { attempts: [attempt(LATEST, state, 'x')] }),
      );
    api.answer(latest('running'));
    const evidence = openPanel();
    await waitFor(() => {
      expect(stream().url).toContain(`attempt=${LATEST}`);
    });
    const opened = FakeEventSource.opened.length;
    act(() => {
      stream().emit(ready);
      stream().fail();
    });
    expect(evidence.current.steps.isPending).toBe(true);
    await waitFor(() => {
      expect(evidence.current.steps.isSuccess).toBe(true);
    });
    // Opening again on a loss would pass by the waits between two openings.
    expect(FakeEventSource.opened).toHaveLength(opened);
    api.answer(latest('published'));
    act(() => {
      stream().emit(ready);
    });
    await waitFor(() => {
      expect(stream().url).not.toContain('attempt');
    });
    expect(evidence.current.steps.isSuccess).toBe(true);
  });

  it('SWB-9 SWB-43 polls only while there is no live stream', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = inspectionApi();
    const evidence = openPanel();
    await waitFor(() => {
      expect(evidence.current.steps.isSuccess).toBe(true);
    });
    const sent = api.requests.length;
    // Longer than the interval of a settled story, shorter than the silence that ends a stream.
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    expect(api.requests).toHaveLength(sent);
    act(() => {
      stream().fail();
    });
    await act(() => vi.advanceTimersByTimeAsync(20_000));
    // The read of the loss, and one interval.
    expect(api.requests).toHaveLength(sent + 2);
  });

  it('SWB-9 after a read succeeds, reads a running attempt as often as before the failures', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const api = inspectionApi();
    const running = () =>
      HttpResponse.json(
        steps('one', { attempts: [attempt(LATEST, 'running', 'x')] }),
      );
    api.answer(running);
    const evidence = openPanel();
    await waitFor(() => {
      expect(stream().url).toContain(`attempt=${LATEST}`);
    });
    act(() => {
      stream().emit(ready);
      stream().fail();
    });
    await waitFor(() => {
      expect(evidence.current.steps.isSuccess).toBe(true);
    });
    api.answer(refusal(503, 'unavailable'));
    // Long enough for four failed reads.
    await act(() => vi.advanceTimersByTimeAsync(60_000));
    expect(evidence.current.steps.errorUpdateCount).toBeGreaterThanOrEqual(4);
    api.answer(running);
    await act(() => vi.advanceTimersByTimeAsync(30_000));
    expect(evidence.current.steps.isSuccess).toBe(true);
    const sent = api.requests.length;
    await act(() => vi.advanceTimersByTimeAsync(10_000));
    expect(api.requests.length - sent).toBeGreaterThanOrEqual(4);
  });

  it('SWB-43 a failed read is not sent again when the browser reconnects', async () => {
    const api = inspectionApi();
    api.answer(refusal(503, 'unavailable'));
    const evidence = openPanel();
    await waitFor(() => {
      expect(evidence.current.steps.isError).toBe(true);
    });
    const sent = api.requests.length;
    act(() => {
      onlineManager.setOnline(false);
    });
    await reconnect();
    expect(api.requests).toHaveLength(sent);
  });

  it('SWB-43 a read asked for offline is tried at once and not sent on reconnect', async () => {
    const api = inspectionApi();
    const evidence = openPanel();
    await waitFor(() => {
      expect(evidence.current.steps.isSuccess).toBe(true);
    });
    const sent = api.requests.length;
    act(() => {
      onlineManager.setOnline(false);
    });
    await act(async () => {
      await evidence.current.steps.refetch();
    });
    expect(api.requests).toHaveLength(sent + 1);
    await reconnect();
    expect(api.requests).toHaveLength(sent + 1);
  });
});
