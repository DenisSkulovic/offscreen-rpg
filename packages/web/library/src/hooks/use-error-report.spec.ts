import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useErrorReport } from './use-error-report';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('a defect that a boundary caught', () => {
  it('LW-24 is reported to the browser once, however often the fallback renders', () => {
    // The browser hands what it is given to the page's `error` listeners; happy-dom has no such function.
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const defect = new TypeError('broken');
    const { rerender } = renderHook(() => {
      useErrorReport(defect);
    });
    rerender();
    expect(reportError.mock.calls).toEqual([[defect]]);
  });
});
