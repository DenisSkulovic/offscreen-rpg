import { scopedQueryClient } from '@offscreen/authn-web/testing';
import { renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { queryWrapper } from '../../test/fixtures/render';
import { OWNER, STORY } from '../../test/fixtures/story';
import { journalPlaceOptions } from '../queries';
import { useKeepJournalPlace } from './use-keep-journal-place';

describe('useKeepJournalPlace', () => {
  it('SPW-66 keeps the passage read, until the journal itself is the place', () => {
    const client = scopedQueryClient();
    const place = () =>
      client.getQueryData(journalPlaceOptions(OWNER, STORY).queryKey);
    const first: { passage: number | null | undefined } = { passage: 2 };
    const { rerender } = renderHook(
      ({ passage }) => {
        useKeepJournalPlace(OWNER, STORY, passage);
      },
      {
        wrapper: queryWrapper(client),
        initialProps: first,
      },
    );
    expect(place()).toBe(2);
    rerender({ passage: undefined });
    expect(place()).toBe(2);
    rerender({ passage: null });
    expect(place()).toBeNull();
  });
});
