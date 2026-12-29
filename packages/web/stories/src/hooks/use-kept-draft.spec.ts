import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { ACCOUNT_TAG, TYPED_KEY } from '../../test/fixtures/api';
import { useKeptDraft } from './use-kept-draft';

const kept = () => window.sessionStorage.getItem(TYPED_KEY);

describe('useKeptDraft', () => {
  it('STW-99 writes what was changed when the form is left, and nothing before a change', () => {
    const first = renderHook(() => useKeptDraft(ACCOUNT_TAG));
    first.unmount();
    expect(kept()).toBeNull();

    const form = renderHook(() => useKeptDraft(ACCOUNT_TAG));
    act(() => {
      form.result.current.change({ premise: ' Fish ' });
    });
    form.unmount();

    const again = renderHook(() => useKeptDraft(ACCOUNT_TAG));
    expect(again.result.current.draft.premise).toBe(' Fish ');
  });

  it('STW-99 writes at once when the tab is hidden', () => {
    const form = renderHook(() => useKeptDraft(ACCOUNT_TAG));
    act(() => {
      form.result.current.change({ premise: 'Fish' });
    });
    Object.defineProperty(document, 'visibilityState', {
      configurable: true,
      get: () => 'hidden',
    });
    document.dispatchEvent(new Event('visibilitychange'));
    expect(kept()).toContain('Fish');
    Reflect.deleteProperty(document, 'visibilityState');
  });
});
