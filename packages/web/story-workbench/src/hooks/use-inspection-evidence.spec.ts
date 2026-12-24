import { onlineManager, QueryClient } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { inspectionApi, refusal } from '../../test/fixtures/api';
import {
  installEventSource,
  ready,
  stream,
} from '../../test/fixtures/event-source';
import { LATEST, OWNER_TAG, STORY } from '../../test/fixtures/evidence';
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
        }),
      { wrapper: providing(new QueryClient()) },
    );
    await waitFor(() => {
      expect(result.current.read.chosen?.attempt.attemptId).toBe(LATEST);
    });
  });

  it('SWB-23 a failed read is not sent again when the browser reconnects', async () => {
    const api = inspectionApi();
    api.answer(refusal(503, 'unavailable'));
    const evidence = openPanel();
    await waitFor(() => {
      expect(evidence.current.read.failed).toBe(true);
    });
    const sent = api.requests.length;
    act(() => {
      onlineManager.setOnline(false);
    });
    await reconnect();
    expect(api.requests).toHaveLength(sent);
  });

  it('SWB-23 a read asked for offline is tried at once and not sent on reconnect', async () => {
    const api = inspectionApi();
    const evidence = openPanel();
    await waitFor(() => {
      expect(evidence.current.read.attempts).toBeDefined();
    });
    const sent = api.requests.length;
    act(() => {
      onlineManager.setOnline(false);
    });
    await act(async () => {
      await evidence.current.read.onRetry();
    });
    expect(api.requests).toHaveLength(sent + 1);
    await reconnect();
    expect(api.requests).toHaveLength(sent + 1);
  });
});
