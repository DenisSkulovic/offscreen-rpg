import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  ACCOUNT_TAG,
  OTHER_ACCOUNT_TAG,
  TYPED_KEY,
} from '../../test/fixtures/api';
import { useTypedTextGuard } from './use-typed-text-guard';

const entry = JSON.stringify({ writer: ACCOUNT_TAG });
const kept = () => window.sessionStorage.getItem(TYPED_KEY);

describe('useTypedTextGuard', () => {
  it('STW-101 removes the entry for another account only', () => {
    window.sessionStorage.setItem(TYPED_KEY, entry);
    renderHook(() => {
      useTypedTextGuard(ACCOUNT_TAG);
    });
    expect(kept()).toBe(entry);
    renderHook(() => {
      useTypedTextGuard(OTHER_ACCOUNT_TAG);
    });
    expect(kept()).toBeNull();
  });
});
