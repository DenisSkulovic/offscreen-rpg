import { QueryClient } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import { inspectionApi } from '../../test/fixtures/api';
import { installEventSource } from '../../test/fixtures/event-source';
import { LATEST, OWNER_TAG, STORY } from '../../test/fixtures/evidence';
import { providing } from '../../test/fixtures/render';

import { useInspectionEvidence } from './use-inspection-evidence';

beforeEach(installEventSource);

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
});
