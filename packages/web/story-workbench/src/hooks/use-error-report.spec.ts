import { renderHook } from '@testing-library/react';
import { StrictMode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { useErrorReport } from './use-error-report';

describe('useErrorReport', () => {
  it('SWB-4 hands a defect to the browser once, however often the notice renders', () => {
    // happy-dom has no such function.
    const reportError = vi.fn();
    vi.stubGlobal('reportError', reportError);
    const defect = new TypeError('broken');
    const { rerender } = renderHook(
      () => {
        useErrorReport(defect);
      },
      { wrapper: StrictMode },
    );
    rerender();
    expect(reportError.mock.calls).toEqual([[defect]]);
  });
});
