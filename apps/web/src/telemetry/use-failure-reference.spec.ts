import { cleanup, renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  openStoryPage,
  sendBeacon,
  sentReports,
} from '../../test/fixtures/beacon';
import { useFailureReference } from './use-failure-reference';

beforeEach(() => {
  openStoryPage();
});
afterEach(() => {
  cleanup();
});

describe('WEB-28 WEB-43 the reference an error page shows', () => {
  it('is a new one for a failure in the browser, reported once through StrictMode and later renders', async () => {
    const { result, rerender } = renderHook(
      () => useFailureReference(new TypeError('private detail')),
      { wrapper: StrictMode },
    );
    const first = result.current;
    rerender();
    expect(result.current).toBe(first);
    expect(await sentReports()).toEqual([
      {
        type: 'error',
        errorClass: 'TypeError',
        reference: first,
        route: '/stories/[storyId]',
      },
    ]);
  });

  it('is the digest of a failure on the server, which the server recorded: nothing is reported', () => {
    const error = Object.assign(new Error('server detail'), {
      digest: '2338947421',
    });
    const { result } = renderHook(() => useFailureReference(error));
    expect(result.current).toBe('2338947421');
    expect(sendBeacon).not.toHaveBeenCalled();
  });
});
