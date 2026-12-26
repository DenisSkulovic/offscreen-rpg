import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  id,
  OWNER_TAG,
  RECORD_KEY,
  startRecord,
  storedRecord,
} from '../../test/fixtures/api';
import { useRecordRemoval } from './use-record-removal';

describe('useRecordRemoval', () => {
  it('STW-75 STW-81 keeps the record until the start is found, then removes it', () => {
    window.sessionStorage.setItem(
      RECORD_KEY,
      JSON.stringify(startRecord(id(9))),
    );
    const hook = renderHook(
      ({ found }) => {
        useRecordRemoval(OWNER_TAG, id(9), found);
      },
      { initialProps: { found: false } },
    );
    expect(storedRecord()).not.toBeNull();
    hook.rerender({ found: true });
    expect(storedRecord()).toBeNull();
  });
});
